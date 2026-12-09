export type LearningText = { en: string; fa: string };

export type LessonStatus =
  | "locked"
  | "preparing"
  | "ready"
  | "watching"
  | "quizReady"
  | "failed"
  | "completed";

export type LessonListItem =
  | { status: "locked"; number: number }
  | { status: Exclude<LessonStatus, "locked">; number: number; id: string; title: LearningText };

export type QuizQuestion = {
  prompt: LearningText;
  options: LearningText[];
};

export type LessonDetail = {
  id: string;
  revision: number;
  number: number;
  title: LearningText;
  description: LearningText;
  status: Exclude<LessonStatus, "locked">;
  watchPercent: number;
  passPercent: number;
  watchedPercent: number;
  resumeMs: number;
  attemptCount: number;
  lastScore: number | null;
  lastAttemptPassed: boolean | null;
  media: { video: string; cover?: string; captionsEn?: string; captionsFa?: string } | null;
  questions: QuizQuestion[] | null;
};

export type CourseView = {
  lessons: LessonListItem[];
  percent: number;
  completed: boolean;
  continueId: string | null;
};

export type QuizResult = {
  score: number;
  passed: boolean;
  number: number;
  feedback: { correct: boolean; explanation: LearningText }[];
};
