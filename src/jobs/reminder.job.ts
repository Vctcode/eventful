import cron from 'node-cron';
import { processDueReminders } from '../services/reminder.service';

export function startReminderJob() {
  return cron.schedule('* * * * *', async () => {
    try {
      const n = await processDueReminders();
      if (n) console.log(`[reminders] sent ${n}`);
    } catch (e) {
      console.error('[reminders] failed', (e as Error).message);
    }
  });
}
