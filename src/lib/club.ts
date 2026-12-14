/**
 * tonite membership copy, shared by the /join page, the booking confirmation card and the server
 * (which stores CLUB_CONSENT with each member as the record of what they agreed to).
 * Change CLUB_CONSENT only with care: rows keep the old wording, which is the point.
 */
export const CLUB_NAME = "tonite Nagpur";

export const CLUB_PITCH = "First dibs on events, member-only prices, all things Nagpur.";

export const CLUB_CONSENT =
  "By joining, you agree to get occasional messages from tonite about events, offers and picks in Nagpur, by WhatsApp, SMS and in your tonite inbox. Free. Leave anytime from your profile.";

export const CLUB_PERKS: { title: string; body: string }[] = [
  { title: "First dibs", body: "Hear about big nights before everyone else, and get early access to tickets when they go on sale." },
  { title: "Member-only prices", body: "Special prices and offers on select events, only for members." },
  { title: "All things Nagpur", body: "The best of what's on each week: gigs, comedy, food, sports and the places worth going." },
];
