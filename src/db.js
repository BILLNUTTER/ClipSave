import mongoose from "mongoose";

export async function connectDb(uri) {
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // Build the unique indexes (email, phone) before accepting sign-ups.
  await mongoose.connection.syncIndexes?.().catch(() => {});
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect().catch(() => {});
}
