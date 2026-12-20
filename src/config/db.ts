import dns from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env';

export async function connectDb(uri = env.mongoUri) {
  // some routers refuse the SRV lookup mongodb+srv needs
  if (env.dnsServers.length) dns.setServers(env.dnsServers);
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  if (!env.isTest) console.log('[db] connected');
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
