import { test } from "node:test";
import assert from "node:assert/strict";
import { courses, member } from "../../../scripts/dna-fixture";
import { seed } from "./seed";
import prisma from "@/lib/prisma";
import { guidance } from "./path";
import {
  takeLessonQuiz,
  takeFinal,
  openPlayback,
  stream,
} from "@/server/academy/managed";
import { scope } from "@/lib/academy/placement";
import { json } from "./model";
test(
  "entitlements, locked lesson, video, quiz and final",
  { skip: !process.env.DNA_TEST },
  async () => {
    await courses();
    assert.deepEqual((await seed(prisma)).unmatched, []);
    for (const tier of ["FULL_PATH", "COACH"]) {
      const { id: userId } = await prisma.user.create({
        data: { name: "QA", email: crypto.randomUUID() + "@dna.test" },
      });
      await member(userId, tier);
      const revisionId = (
        await prisma.dnaRevision.findFirstOrThrow({
          where: { published: true },
        })
      ).id;
      const a = await prisma.dnaAttempt.create({
        data: {
          userId,
          kind: "initial_assessment",
          revisionId,
          algorithm: "fixture",
          sample: [],
          excluded: true,
          submittedAt: new Date(),
          result: json({ scores: { K: { value: 100 } }, lessons: ["3.2"] }),
        },
      });
      const g = await guidance(a.id, userId);
      assert.equal(g.next?.lesson, tier === "COACH" ? "1.1" : "2.0");
      assert(
        g.plans.filter((p) => p.tier === "FULL_PATH").every((p) => !p.enabled),
      );
      assert.equal(g.target, "3.2");
      const exam = () => ({
        revision: 1,
        answers: [0, 0, 0, 0, 1],
        requestId: crypto.randomUUID(),
      });
      await assert.rejects(takeLessonQuiz(userId, "qa-3.2", exam()));
      if (tier === "COACH") {
        const id = "qa-1.1",
          lesson = await prisma.academyLesson.findUniqueOrThrow({
            where: { id },
          });
        await assert.rejects(takeLessonQuiz(userId, id, exam()));
        await assert.rejects(takeFinal(userId, scope[0], exam()));
        const versionId = lesson.liveVersionId!;
        await prisma.academyVideoVersion.update({
          where: { id: versionId },
          data: {
            hls: {
              directory: "hls-a",
              variants: [
                {
                  width: 960,
                  height: 540,
                  bandwidth: 1000000,
                  segments: Array(30).fill(4),
                },
              ],
            },
          },
        });
        const session = crypto.randomUUID();
        const lease = await openPlayback(userId, session, id, versionId);
        const manifest = (who: string, auth: string) =>
          stream(
            new Request("http://127.0.0.1" + lease.playlist),
            who,
            auth,
            lease.token,
            "master.m3u8",
          );
        await assert.rejects(manifest("legacy-user", session));
        await assert.rejects(manifest(userId, "another-session"));
        const response = await manifest(userId, session);
        assert.match(await response.text(), /#EXT-X-STREAM-INF/);
        assert.match(response.headers.get("cache-control") ?? "", /no-store/);
        await assert.rejects(takeLessonQuiz(userId, id, exam()));
        await prisma.academyPlayback.update({
          where: { userId_versionId: { userId, versionId } },
          data: { completedAt: new Date(), contiguousMs: 120000 },
        });
        assert.equal(
          (
            await takeLessonQuiz(userId, id, {
              ...exam(),
              answers: [0, 0, 0, 1, 1],
            })
          ).passed,
          false,
        );
        assert.equal((await takeLessonQuiz(userId, id, exam())).passed, true);
        assert.equal((await takeFinal(userId, scope[0], exam())).passed, true);
        assert(
          (
            await prisma.academyEnrollment.findFirstOrThrow({
              where: { userId },
            })
          ).finishedAt,
        );
      }
    }
  },
);
