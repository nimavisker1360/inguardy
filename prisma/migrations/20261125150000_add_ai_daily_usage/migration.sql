CREATE TABLE "AiDailyUsage" (
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "used" INTEGER NOT NULL,
    CONSTRAINT "AiDailyUsage_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "AiDailyUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
