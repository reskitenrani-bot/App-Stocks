import { getNews } from "../actions/finnhub.action";
import { getAllUserForNewsEmail } from "../actions/user.actions";
import { getWatchlistSymbolsByEmail } from "../actions/watchlist.action";
import { sendNewsSummaryEmail, sendWelcomeEmail } from "../nodemailer";
import { formatDateToday } from "../utils";
import { inngest } from "./client";
import { NEWS_SUMMARY_EMAIL_PROMPT, PERSONALIZED_WELCOME_EMAIL_PROMPT } from "./prompt";

export const sendSignUpEmail = inngest.createFunction(
    {id: 'sign-up-email'},
    {event: 'app/user.created'},
    async ({event, step}) => {
        const userProfile = `
            - Country: ${event.data.country}
            - Invesment goals: ${event.data.invesmentGoals}
            - Risk tolerance: ${event.data.riskTolerance}
            - Preferred industry: ${event.data.preferredIndustry}
        `

        const prompt = PERSONALIZED_WELCOME_EMAIL_PROMPT.replace('{{userProfile}}', userProfile);

        const response = await step.ai.infer('generate-welcome-intro', {
            model: step.ai.models.gemini({ model: 'gemini-2.5-flash-lite-preview-06-17' }),
            body: {
                contents: [
                    {
                        role: 'user',
                        parts: [
                            {
                                text: prompt
                            }
                        ]
                    }
                ]
            }
        })

        await step.run('send-welcome-email', async () => {
            const part = response.candidates?.[0]?.content?.parts?.[0];
            const intoText = (part && 'text' in part ? part.text : null) || 'Thanks for joining Signalist. you now have the tools to track markets and make smart moves.'

            const { data: {email, name} } = event;

            return await sendWelcomeEmail({ email, name, intro: intoText })
        })

        return {
            success: true,
            message: 'Welcome email sent successfully.'
        }
    }
)

export const sendDailyNewsSummary = inngest.createFunction(
    {id: 'dialy-news-summary'},
    [ { event: 'app/send.daily.news' }, { cron: '0 12 * * *' } ],
    async ({step}) => {
        // Step #1: Get all users for news delivery
        const users = await step.run('get-all-users', getAllUserForNewsEmail)

        if(!users || users.length === 0) return { success: false, message: 'No users found for news email' }

        // Step #2: For each user, get watchlist symbols -> fetch news (fallback to general)
        const results = await step.run('fetch-user-news', async () => {
            const perUser: Array<{ user: User; articles: MarketNewsArticle[] }> = [];
            for (const user of users as User[]) {
                try {
                    const symbols = await getWatchlistSymbolsByEmail(user.email);
                    let articles = await getNews(symbols);
                    // Enforce max 6 articles per user
                    articles = (articles || []).slice(0, 6);
                    // If still empty, fallback to general
                    if (!articles || articles.length === 0) {
                        articles = await getNews();
                        articles = (articles || []).slice(0, 6);
                    }
                    perUser.push({ user, articles });
                } catch (e) {
                    console.error('daily-news: error preparing user news', user.email, e);
                    perUser.push({ user, articles: [] });
                }
            }
            return perUser;
        });

        // Step #3: Summarize news via AI for each user
        const userNewsSummaries: { user: User; newsContent: string | null }[] = [];

        for (const {user, articles} of results) {
            try {
                const prompt = NEWS_SUMMARY_EMAIL_PROMPT.replace('{{newsData}}', JSON.stringify(articles, null, 2));

                const response = await step.ai.infer(`summerize-news-${user.email}`, {
                    model: step.ai.models.gemini({model: 'gemini-2.5-flash-lite-preview-06-17'}),
                    body: {
                        contents: [{role: 'user', parts: [{text:prompt}]}]
                    }
                })

                const part = response.candidates?.[0]?.content?.parts?.[0];
                const newsContent = (part && 'text' in part ? part.text : null) || 'No market news.';

                userNewsSummaries.push({user, newsContent})
            } catch (error) {
                console.error('Failed to summerize news for : ', user.email, error);
                userNewsSummaries.push({user, newsContent: null})
                
            }
        }

        // Step #4: Send emails
        await step.run('send-news-emails', async () => {
            await Promise.all(
                userNewsSummaries.map(async ({user, newsContent}) => {
                    if(!newsContent) return false;

                    return await sendNewsSummaryEmail({email: user.email, date: formatDateToday, newsContent})
                })
            )
        })

        return {
            success: true,
            message: 'Daily news summary emails sent successfully'
        }
    }
)