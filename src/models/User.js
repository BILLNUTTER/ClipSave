import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // E.164, e.g. +254712345678
    phone: { type: String, required: true, unique: true, trim: true },
    phoneCountry: { type: String, required: true, uppercase: true, minlength: 2, maxlength: 2 },
    passwordHash: { type: String, required: true, select: false },

    status: { type: String, enum: ["active", "suspended"], default: "active", index: true },
    // Bumping this signs the user out everywhere (used on suspension).
    tokenVersion: { type: Number, default: 0 },

    lastLoginAt: Date,
    loginCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model("User", userSchema);

export function publicUser(u) {
  return {
    id: String(u._id),
    email: u.email,
    phone: u.phone,
    createdAt: u.createdAt,
  };
}
