import { z } from "zod";

/** The public contact form (/contact). `company` is a honeypot: people never see it, bots fill it. */
export const ContactSchema = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(80, "Keep your name under 80 characters"),
  email: z.string().trim().max(120).email("Enter a valid email"),
  message: z.string().trim().min(5, "Write a few words").max(3000, "Keep it under 3000 characters"),
  company: z.string().max(200).optional(),
});
export type ContactInput = z.infer<typeof ContactSchema>;
