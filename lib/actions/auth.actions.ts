'use server'

import { headers } from "next/headers";
import { auth } from "../better-auth/auth";
import { inngest } from "../inggest/client";

export const signUpWithEmail = async ({email, password, fullName, country, investmentGoals, riskTolerance, preferredIndustry}: SignUpFormData) => {
    try {
        const response = await auth.api.signUpEmail({
            body: {
                email, password, name: fullName
            }
        })

        if(response) {
            await inngest.send({
                name: 'app/user.created',
                data: {
                    email,
                    name: fullName,
                    country,
                    investmentGoals,
                    riskTolerance,
                    preferredIndustry
                }
            })
        }

        return {
            success: true,
            data: response
        }
    } catch (error) {
        console.log('Sign Up Failed', error);
        return {
            success: false,
            message: "Sign up failed!"
        }
        
    }
}

export const signInWithEmail = async ({email, password}: SignInFormData) => {
    try {
        const response = await auth.api.signInEmail({
            body: {
                email, password
            }
        })

        return {
            success: true,
            data: response
        }
    } catch (error) {
        console.log('Sign In Failed', error);
        return {
            success: false,
            message: "Sign In failed!"
        }
        
    }
}

export const signOut = async () => {
    try {
        await auth.api.signOut({headers: await headers()})
    } catch (error) {
       console.log('Sign out failed', error);
       return {
        success: false,
        error: "Sign out failed"
       }
        
    }
}