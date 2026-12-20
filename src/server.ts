import { createApp } from './app';
import { connectDb } from './config/db';
import { env } from './config/env';
import { getCache } from './lib/cache';
import { startReminderJob } from './jobs/reminder.job';

async function main() {
  await connectDb();
  getCache();
  startReminderJob();
  createApp().listen(env.port, () => {
    console.log(`Eventful API on ${env.appUrl}  ·  docs at ${env.appUrl}/docs`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
