import mongoose from "mongoose";

/** A log row for every save attempt. Files themselves are never stored. */
const downloadSchema = new mongoose.Schema(
  {
    // Set only when accounts are switched on.
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    // Random id from the visitor's cookie, and a keyed hash of their IP (never the raw address).
    visitor: { type: String, index: true },
    ipHash: { type: String, index: true },
    url: { type: String, maxlength: 500 },
    host: { type: String, index: true },
    mode: { type: String, enum: ["video", "audio", "auto"], default: "auto" },
    status: { type: String, enum: ["ok", "failed"], required: true },
    source: String, // yt-dlp | direct | twitter-embed | opengraph
    files: { type: Number, default: 0 },
    bytes: { type: Number, default: 0 },
    error: { type: String, maxlength: 300 },
    durationMs: Number,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

downloadSchema.index({ createdAt: -1 });

export const Download = mongoose.models.Download || mongoose.model("Download", downloadSchema);
