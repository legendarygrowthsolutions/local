/**
 * Every host-facing feature, as a title and a one-liner, grouped by area.
 *
 * One list feeds three things: the features page (/for-hosts/features), its structured data, and its
 * markdown twin. Keep it pure (no database, no `server-only`) and keep it honest: only list what a host
 * can do in the product today.
 */

export interface HostFeature {
  title: string;
  body: string;
}

export interface HostFeatureGroup {
  id: string;
  /** Short label for jump links. */
  label: string;
  /** Section heading. */
  title: string;
  lede: string;
  features: HostFeature[];
}

export const HOST_FEATURE_GROUPS: HostFeatureGroup[] = [
  {
    id: "getting-started",
    label: "Getting started",
    title: "Host accounts and verification",
    lede: "Apply once as an organiser or a venue. Every host is checked by a person before anything goes public.",
    features: [
      { title: "Five-minute application", body: "Apply as an event organiser, sports venue, workshop host or community with your brand, city and contact details." },
      { title: "Verified hosts", body: "Our team reviews every host and every public listing, so guests know they're booking with someone real." },
      { title: "Free events without paperwork", body: "Free events and RSVPs need no PAN or bank details; add them only when you want to sell paid tickets." },
      { title: "Application tracking", body: "See whether your application is in review, approved or needs changes, and resubmit without uploading documents again." },
      { title: "Quick organiser account", body: "Start a private-events account with just a group name and a city, with no review to wait for." },
      { title: "Claim your business", body: "Already have a page here? Take it over with a one-time code sent to your listed number, or by uploading proof of ownership." },
      { title: "Several brands, one login", body: "Switch between the hosts you belong to from the console without logging out." },
    ],
  },
  {
    id: "event-listings",
    label: "Event listings",
    title: "Event listing and ticket setup",
    lede: "Pick how people book and the listing builds itself around it, from a free meetup to a week-long festival.",
    features: [
      { title: "Step-by-step listing wizard", body: "Basics, location and photos, booking setup, pricing and policies, each checked as you go, with a full review at the end." },
      { title: "Five ways to book", body: "Choose info only, free RSVP, paid tickets, slot booking or team registration for each listing." },
      { title: "Single-day events", body: "Set a date with start and end times, including shows that run past midnight." },
      { title: "Multi-day events", body: "Run 2 to 7 day events with tickets for a specific day, any one day, or a season pass for all days." },
      { title: "Recurring batches", body: "Repeat a class or workshop weekly for 2 to 16 weeks, with its own seat count for every batch." },
      { title: "Timed entry", body: "Open an exhibition or attraction over a date range with closed weekdays, several entry windows a day and a visitor cap per window." },
      { title: "Ticket tiers", body: "Add ticket tiers, each with its own name, price, quantity, description and per-order limit." },
      { title: "Team registrations", body: "Run leagues and tournaments with divisions, a fee per team and a fixed number of team slots." },
      { title: "Free RSVPs with a cap", body: "Set a capacity for a free event and RSVPs close on their own when it's full." },
      { title: "Info-only listings", body: "List an event with no booking at all, with a link out, directions and add-to-calendar." },
      { title: "Photos and cover art", body: "Upload up to 4 photos per listing, or let the listing use generated artwork when you have none." },
      { title: "Age limits and languages", body: "Mark an event All ages, 12+, 16+, 18+ or 21+ and say which languages it's in." },
      { title: "Things to know", body: "Add up to 10 short notes guests should read before they book." },
      { title: "Draft autosave", body: "A listing you're halfway through is kept and offered back to you, and you can save a draft at any step." },
      { title: "Preview before you submit", body: "See the card guests will see and a summary of every step, with a jump back to anything that needs fixing." },
      { title: "Safe edits to live listings", body: "Dates, capacity and opening hours change at once, and bigger edits are reviewed while the live version stays up." },
      { title: "Few-left signals", body: "Guests see an 'Only a few left' badge on a tier when it's about to sell out." },
      { title: "No overselling", body: "Seats and slots are held for a guest while they pay, so two people can't buy the last ticket." },
    ],
  },
  {
    id: "court-booking",
    label: "Courts & venues",
    title: "Sports court and turf booking",
    lede: "Courts and turfs booked by the slot, with your prices, your hours and one calendar for the whole venue.",
    features: [
      { title: "Courts by the slot", body: "Sell each court in 30, 60 or 90 minute slots." },
      { title: "Per-court setup", body: "Give every court its own sport, indoor or outdoor surface, base price and peak price." },
      { title: "Peak pricing", body: "Charge your peak rate on weekday evenings, weekends or both." },
      { title: "Opening hours and booking window", body: "Set opening hours in 15-minute steps and how far ahead guests can book, from 1 to 60 days." },
      { title: "Buffers and booking length", body: "Leave up to 30 minutes between slots and cap one booking at 1 to 4 hours." },
      { title: "Amenities", body: "Show parking, washrooms, floodlights, a café, equipment on rent and more on your venue page." },
      { title: "Any-court booking", body: "Guests can book 'any court' and see a time as free whenever at least one court has it." },
      { title: "Court calendar", body: "See every court against the clock for a day, with free, booked, checked-in, blocked and peak slots marked." },
      { title: "Book or block from the calendar", body: "Tap a free slot to book it for a guest or block it for maintenance, coaching or a private event." },
      { title: "Bulk book and block", body: "Book or block several courts over a date range and chosen weekdays, up to 200 slots in one go." },
    ],
  },
  {
    id: "private-events",
    label: "Private events",
    title: "Private, invite-only events",
    lede: "Events that never appear on the site or in search and open only for people who have your link.",
    features: [
      { title: "Private events", body: "Set up an invite-only event with free RSVPs, or paid tickets once you're verified." },
      { title: "Share link and QR code", body: "Every private event gets its own link and QR code to send to your guests." },
      { title: "Regenerate the link", body: "Replace the link at any time and the old one stops working." },
      { title: "Password on the link", body: "Add a password so guests need both the link and the password to see the event." },
      { title: "Live straight away", body: "Private events skip the review queue and open for bookings the moment you create them." },
    ],
  },
  {
    id: "festival-tools",
    label: "Festivals",
    title: "Festival and multi-day event tools",
    lede: "Switch on Event tools for a ticketed listing to get day-wise pricing, passes, cashless cards, booths and live numbers.",
    features: [
      { title: "Event tools switch", body: "Turn festival tools on for any ticketed listing yourself, and turn them off to go back to simple tickets." },
      { title: "Day-wise prices", body: "Give entry and every add-on its own price and stock for each day of the event." },
      { title: "Online and counter prices", body: "Set one price for booking ahead and another for buying at the venue." },
      { title: "Add-ons", body: "Sell extras such as a movie night or a DJ set on top of a day's entry." },
      { title: "Online-only or counter-only items", body: "Choose whether each item sells online, at the counter or both." },
      { title: "Season pass tiers", body: "Create up to 6 pass tiers that open one after another, so early bird gives way to regular as it sells out." },
      { title: "Passes with bundled add-ons", body: "Include add-on credits in a pass tier that the guest can use on any day." },
      { title: "Tap-card wallet", body: "Run a cashless event on prepaid tap cards, with your own card fee, top-up limits and maximum balance." },
      { title: "Booths", body: "Set up gates, help desks, top-up counters, food and drink stalls and activity booths for the event." },
      { title: "Stall menus", body: "Give each stall its own menu and prices, and add up to 100 items at once." },
      { title: "GST per stall", body: "Set a GST rate for each food stall, either included in menu prices or added on top of the bill." },
      { title: "Vendor details", body: "Keep each stall's business name, GSTIN and FSSAI number on record and see them in your reports." },
      { title: "Price changes reach staff in seconds", body: "Change a price or a menu and staff devices pick it up within seconds." },
      { title: "Live festival dashboard", body: "Watch ticket revenue, people admitted, wallet money loaded and spent, and sales by booth, refreshed every 15 seconds." },
      { title: "Admissions by hour", body: "See how many people came through the gates each hour and each day." },
      { title: "Festival exports", body: "Download sales, admissions, staff handover and the wallet ledger as CSV, for one day or all days." },
      { title: "Activity log", body: "Search one timeline of every top-up, charge, refund, admission and setup change by card, booking code or phone number." },
    ],
  },
  {
    id: "staff-app",
    label: "Staff app",
    title: "On-ground staff app",
    lede: "Your gate, desk and stall staff work in the browser on any phone, tablet or laptop, and see only the booths and actions you give them.",
    features: [
      { title: "Staff sign-in by phone", body: "Add staff by mobile number and they sign in with a one-time code, with no access to your console, bookings or payouts." },
      { title: "Staff permissions", body: "Choose exactly what each person can do, from scanning and selling to top-ups, refunds and viewing stats." },
      { title: "Role presets", body: "Start from ready-made roles for gate, help desk, top-up counter, booth, food vendor and supervisor." },
      { title: "Booth-level access", body: "Limit a staff member to the booths they work at, or give them every booth." },
      { title: "Ready-to-send invite", body: "Copy an invite message to paste into WhatsApp or SMS for each staff member." },
      { title: "Gate scanning", body: "Scan ticket QR codes with a handheld scanner or the phone camera, or type the code in." },
      { title: "Clear gate verdicts", body: "Staff see at once whether a ticket is good, already used, not valid today or invalid." },
      { title: "Counter sales", body: "Sell walk-in entry, add-ons and passes at the counter at your counter prices." },
      { title: "Card issue", body: "Hand a tap card to a guest, linked to their booking or phone number, with their add-ons loaded onto it. Cards are read with a USB card reader or by typing the card number." },
      { title: "Top-ups", body: "Load money onto a card and record whether it came in as cash, UPI or card." },
      { title: "Complimentary top-ups", body: "Let only the staff you choose add complimentary balance to a card." },
      { title: "Stall charging", body: "Build an order from the stall menu and take payment with a tap, with GST and discounts worked out for you." },
      { title: "Activity credits", body: "One tap at an activity booth uses one credit for that add-on." },
      { title: "Card lookup", body: "Check a card's balance, credits and recent history at any desk." },
      { title: "Block and replace cards", body: "Block a lost card and move its balance and credits to a new one." },
      { title: "Refunds to the card", body: "Refund a charge or a used credit back onto the guest's card, with a note on record." },
      { title: "Shift handover", body: "Every staff member sees what they should hand over at the end of the day, split by cash, UPI and card." },
      { title: "No double charges", body: "A repeated tap or a retried request never charges a card twice." },
    ],
  },
  {
    id: "booking-management",
    label: "Bookings",
    title: "Booking and guest management",
    lede: "Search, change and settle any booking from your phone, with every change kept on record.",
    features: [
      { title: "Bookings list", body: "See today's, upcoming and past bookings, filter by listing or source, and search by name, phone or booking code." },
      { title: "Walk-ins and phone bookings", body: "Record a booking yourself for a court or an event, paid by cash, UPI, card, later or complimentary." },
      { title: "Tickets sold on other channels", body: "Add tickets you sold on WhatsApp, Instagram or at the door so they count against capacity and check in from the same list." },
      { title: "Booking history", body: "Open any booking to see its items, payments, changes and the messages sent to the guest." },
      { title: "Extend a court booking", body: "Add time to a court booking when the slot after it is free." },
      { title: "Extras catalogue", body: "Keep up to 30 extras such as racket rental, lights or a coach, priced per booking or per hour." },
      { title: "Add a charge", body: "Add an extra to a booking and collect for it now or leave it as due." },
      { title: "Collect what's due", body: "Take full or part payment for anything outstanding by cash, UPI or card." },
      { title: "Move a court booking", body: "Shift a booking to another date, court or time; the guest keeps their price and is told about the change." },
      { title: "Cancel with a refund", body: "Cancel a booking with a full, half or no refund, and online payments are refunded automatically." },
      { title: "Team notes", body: "Leave notes on a booking that only your team can see." },
      { title: "No-show tracking", body: "Mark no-shows, and guests with repeated no-shows lose the option to pay at the venue." },
      { title: "Guest reschedule rules", body: "Decide whether guests can move their own booking, how late and how many times." },
    ],
  },
  {
    id: "check-in",
    label: "Check-in",
    title: "QR tickets and check-in",
    lede: "Guests get a QR ticket on their phone and your team scans it at the door with theirs.",
    features: [
      { title: "QR tickets", body: "Every booking comes with a QR ticket that guests can add to their calendar and share." },
      { title: "Phone-camera scanner", body: "Check guests in by scanning their ticket with any phone camera, with no extra hardware." },
      { title: "Code entry", body: "Type the booking code when a guest can't show their QR code." },
      { title: "Clear scan results", body: "See checked in, already checked in with the time, not today or can't check in." },
      { title: "Collect before entry", body: "Pay-at-venue bookings show the amount to collect before you let the guest in." },
      { title: "One-tap check-in", body: "Check a guest in straight from the bookings list." },
    ],
  },
  {
    id: "payments-payouts",
    label: "Payments & payouts",
    title: "Payments, fees and payouts",
    lede: "Guests pay online or at the venue. You see every rupee and get a statement for every week.",
    features: [
      { title: "Online payments", body: "Guests pay securely online at checkout and their booking is confirmed the moment payment succeeds." },
      { title: "Free events are free", body: "No fees for you or your guests on free events, RSVPs and meetups." },
      { title: "Guest-paid convenience fee", body: "The convenience fee and its GST are added for the guest at checkout, not taken from your ticket price." },
      { title: "No fee on your own sales", body: "Bookings you record yourself carry no platform fee." },
      { title: "Pay at the venue", body: "Switch on pay-at-venue with one toggle, then mark bookings paid by cash, UPI or card." },
      { title: "Weekly payouts", body: "Get a statement for every week showing bookings, ticket sales, refunds and what you're owed." },
      { title: "Bank or UPI payout account", body: "Receive payouts to a bank account or a UPI ID." },
      { title: "Payout records", body: "Each paid statement shows the amount, date, method, TDS and UTR reference." },
      { title: "Statement downloads", body: "Download any week's statement, or your whole payout history, as CSV." },
    ],
  },
  {
    id: "discounts",
    label: "Discounts",
    title: "Discounts and member pricing",
    lede: "Discounts that apply on their own at checkout, with no codes for guests to remember.",
    features: [
      { title: "Automatic discounts", body: "Take a percentage or a flat amount off, applied at checkout without a code." },
      { title: "Capped discounts", body: "Put a ceiling on how much a percentage discount can take off." },
      { title: "Member discounts", body: "Tag people by phone number, for example as VIP, and give that group its own price." },
      { title: "One event or all of them", body: "Run a discount on a single event or across everything you host." },
      { title: "Stall discounts", body: "Give money off at food and drink stalls when guests pay with their festival card." },
      { title: "Pause and resume", body: "Switch any discount off and on again without deleting it." },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    title: "Reports and analytics",
    lede: "Know what sold, when people come and who comes back.",
    features: [
      { title: "Weekly dashboard", body: "See this week's bookings, listing views, sales and next payout against last week." },
      { title: "Date ranges", body: "Report on the last 7, 30 or 90 days or any dates you pick, for all listings or one." },
      { title: "Bookings and guests", body: "Track bookings, guests, repeat-guest rate and cancellation rate, each against the previous period." },
      { title: "Revenue breakdown", body: "See ticket value online against at the venue, average per booking, extras sold and what's still due." },
      { title: "Popular hours and days", body: "Find your busiest hours and weekdays." },
      { title: "Court occupancy", body: "Compare booked hours with open hours for every court." },
      { title: "Booking sources", body: "See how bookings split across online, cash, UPI, card, pay later and complimentary." },
      { title: "Top guests", body: "See your 10 most frequent guests with their visits and last visit." },
      { title: "Per-listing performance", body: "Compare bookings and sales across your listings." },
      { title: "CSV export", body: "Export every booking in a date range as CSV." },
    ],
  },
  {
    id: "team",
    label: "Team",
    title: "Team, permissions and alerts",
    lede: "Bring your team in without handing over the books.",
    features: [
      { title: "Owners and managers", body: "Invite managers by mobile number to create listings, handle bookings, check guests in and block slots." },
      { title: "Scoped access", body: "Give a manager everything, or only the venues and events you choose." },
      { title: "Money stays with owners", body: "Revenue, payouts, bank details and settings are hidden from managers." },
      { title: "Console booking rules", body: "Decide who can record bookings, who can change prices and which payment methods your team may take." },
      { title: "Default refund", body: "Set the refund your team gives by default when they cancel an online booking." },
      { title: "Booking alerts", body: "Send new booking, cancellation and reschedule alerts to your team and up to 5 extra numbers." },
      { title: "Quiet hours", body: "Hold alerts back during the hours you choose." },
      { title: "Guest confirmations", body: "Choose whether guests get a confirmation message, including for bookings you record yourself." },
    ],
  },
  {
    id: "promotion",
    label: "Promotion",
    title: "Promotion and discovery",
    lede: "Your listings are put in front of people in your city who are looking for a plan.",
    features: [
      { title: "Your own host page", body: "One link with your bio, contact buttons, social links and every live event and venue." },
      { title: "Custom page link", body: "Choose the name in your page's link." },
      { title: "Location pages", body: "Edit opening hours, photos, contact details and descriptions for each of your locations." },
      { title: "City search and categories", body: "Listings appear in city search, category pages and near-you results." },
      { title: "Today and this-weekend pages", body: "Events are picked up on today, tomorrow, this weekend and monthly what's-on pages." },
      { title: "Google-ready listings", body: "Every listing carries event and venue structured data that search engines read." },
      { title: "Ready for AI assistants", body: "Each public page has a plain-text version that AI assistants can read and cite." },
      { title: "Followers", body: "Guests can follow you and see your listings in their 'From hosts you follow' row." },
      { title: "Share links and previews", body: "Every listing has a share link, and events get a generated preview image for WhatsApp and social apps." },
      { title: "Events feed and calendar", body: "Your public events are included in an open JSON feed and an iCal calendar." },
      { title: "Listing views", body: "See how many people viewed your listings each week." },
    ],
  },
];

export const HOST_FEATURE_COUNT = HOST_FEATURE_GROUPS.reduce((n, g) => n + g.features.length, 0);
