"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import * as quizzes from "@/quiz";
import { syncSoon } from "@/sync";
import { readLessons } from "../learning-state";
import { getLearnerDay } from "../today";
import { viewInterview, type InterviewView } from "./interview-view";

// Each action checks who asks first. The page only names things, and the interview is read here. Null means
// that there is no such interview. What was not taken shows in what comes back.

const interviewSchema = z.object({ interviewId: z.uuid() });
const questionSchema = interviewSchema.extend({ questionId: z.string().max(300) });

/** Drops the screens that the browser keeps for its Back button: Today shows an interview, and Review counts its answers. */
async function shown(interview: quizzes.Interview | null): Promise<InterviewView | null> {
  if (!interview) return null;
  revalidatePath("/", "layout");
  return viewInterview(interview);
}

const minutesSchema = z.literal(quizzes.interviewMinutes);

/** Gives where the interview is: one that begins now, or the one that is running. */
export async function startInterview(minutes: z.input<typeof minutesSchema>): Promise<string> {
  const { id } = await requireLearner();
  const interview = await quizzes.startInterview(id, minutesSchema.parse(minutes), readLessons, await getLearnerDay());
  revalidatePath("/", "layout");
  return interview === null ? "/interview" : `/interview/${interview}`;
}

/** As it is now, for a page that has been open for a while. */
export async function readInterview(asked: z.input<typeof interviewSchema>): Promise<InterviewView | null> {
  const { id } = await requireLearner();
  const interview = await quizzes.getInterview(id, interviewSchema.parse(asked).interviewId);
  return interview && viewInterview(interview);
}

const givenSchema = questionSchema.extend({ response: z.array(z.string().max(5000)).min(1).max(50).nullable(), isEnd: z.boolean() });

export async function giveAnswer(given: z.input<typeof givenSchema>): Promise<InterviewView | null> {
  const { id } = await requireLearner();
  const { interviewId, ...answer } = givenSchema.parse(given);
  return shown(await quizzes.giveAnswer(id, interviewId, answer));
}

/** The model answer of a short question, once the interview is over. */
export async function compareGiven(asked: z.input<typeof questionSchema>): Promise<string | null> {
  const { id } = await requireLearner();
  const { interviewId, questionId } = questionSchema.parse(asked);
  return quizzes.compareGiven(id, interviewId, questionId);
}

const judgedSchema = questionSchema.extend({ selfRating: z.enum(["got-it", "partly", "not-yet"]).optional() });

export async function judgeGiven(judged: z.input<typeof judgedSchema>): Promise<InterviewView | null> {
  const { id } = await requireLearner();
  syncSoon(id);
  const { interviewId, ...answer } = judgedSchema.parse(judged);
  return shown(await quizzes.judgeGiven(id, interviewId, answer));
}
