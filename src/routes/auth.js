import { Router } from "express";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import { User, publicUser } from "../models/User.js";
import { COUNTRIES } from "../lib/countries.js";
import { checkEmail, validateRegistration } from "../lib/validate.js";
import {
  USER_COOKIE,
  USER_MAX_AGE_MS,
  cookieOptions,
  signUserToken,
} from "../lib/tokens.js";
import { requireUser } from "../middleware/security.js";

const BCRYPT_COST = 12;
// Used when the email isn't registered, so response time doesn't reveal it.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password-1", BCRYPT_COST);

function limiter(max, message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: message },
  });
}

export function authRoutes(cfg) {
  const router = Router();

  const setSession = (res, user) =>
    res.cookie(
      USER_COOKIE,
      signUserToken(cfg, user),
      cookieOptions(cfg, { maxAge: USER_MAX_AGE_MS })
    );

  router.get("/countries", (_req, res) => {
    res.set("Cache-Control", "public, max-age=86400");
    res.json({ countries: COUNTRIES });
  });

  router.post(
    "/auth/register",
    limiter(10, "Too many sign-up attempts. Try again in a few minutes."),
    async (req, res) => {
      const result = validateRegistration(req.body);
      if (result.fields) {
        return res.status(400).json({ error: "Check the highlighted fields.", fields: result.fields });
      }
      const { email, phone, phoneCountry, password } = result.values;

      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

      let user;
      try {
        user = await User.create({
          email,
          phone,
          phoneCountry,
          passwordHash,
          lastLoginAt: new Date(),
          loginCount: 1,
        });
      } catch (err) {
        if (err?.code === 11000) {
          const key = Object.keys(err.keyPattern || err.keyValue || {})[0];
          const fields =
            key === "phone"
              ? { phone: "An account with this phone number already exists." }
              : { email: "An account with this email already exists. Log in instead." };
          return res.status(409).json({ error: "That account already exists.", fields });
        }
        throw err;
      }

      setSession(res, user);
      res.status(201).json({ user: publicUser(user) });
    }
  );

  router.post(
    "/auth/login",
    limiter(10, "Too many log-in attempts. Try again in a few minutes."),
    async (req, res) => {
      const email = checkEmail(req.body?.email);
      const password = String(req.body?.password ?? "");
      if (email.error || !password) {
        return res.status(400).json({ error: "Enter your email and password." });
      }

      const user = await User.findOne({ email: email.value }).select("+passwordHash");
      const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
      if (!user || !ok) {
        return res.status(401).json({ error: "Email or password is incorrect." });
      }
      if (user.status !== "active") {
        return res.status(403).json({ error: "This account is suspended." });
      }

      user.lastLoginAt = new Date();
      user.loginCount += 1;
      await user.save();

      setSession(res, user);
      res.json({ user: publicUser(user) });
    }
  );

  router.post("/auth/logout", (_req, res) => {
    res.clearCookie(USER_COOKIE, cookieOptions(cfg, { maxAge: 0 }));
    res.json({ ok: true });
  });

  router.get("/auth/me", requireUser(cfg), (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  return router;
}
