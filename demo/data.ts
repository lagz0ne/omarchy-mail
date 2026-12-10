export const hour = 3_600_000;

export const day = 24 * hour;

export type Person = { readonly name: string; readonly address: string };

export type DemoMail = {
  readonly id: string;
  readonly account: "home" | "work";
  readonly from: Person;
  readonly subject: string;
  readonly ago: number;
  readonly html: string;
  readonly unread?: boolean;
  readonly starred?: boolean;
  readonly folder?: "inbox" | "sent";
  readonly file?: { readonly name: string; readonly type: string; readonly text: string };
  readonly invite?: DemoInvite;
};

export type DemoInvite = {
  readonly uid: string;
  readonly title: string;
  readonly at: number;
  readonly minutes: number;
  readonly where: string;
  readonly call: string;
  readonly rule: string;
  readonly people: readonly Person[];
};

export type DemoEvent = {
  readonly id: string;
  readonly account: "home" | "work";
  readonly calendar: string;
  readonly title: string;
  readonly at: number;
  readonly minutes: number;
  readonly allDay?: boolean;
  readonly where?: string;
  readonly call?: string;
  readonly uid?: string;
  readonly answer?: "accepted" | "tentative" | "declined" | "needsAction";
  readonly mine?: boolean;
  readonly repeats?: boolean;
};

export const me = {
  home: { name: "Sam Carter", address: "sam@carterhome.net" },
  work: { name: "Sam Carter", address: "sam@harborlane.studio" },
} as const;

const priya = { name: "Priya Shah", address: "priya@harborlane.studio" };

const marco = { name: "Marco Bellini", address: "marco@harborlane.studio" };

const leo = { name: "Leo Tanaka", address: "leo@harborlane.studio" };

const dana = { name: "Dana Whitfield", address: "dana@harborlane.studio" };

const jess = { name: "Jess Moreno", address: "jess.moreno@fernmail.net" };

const mom = { name: "Mom", address: "linda.carter@fernmail.net" };

const para = (...lines: readonly string[]) => lines.map((l) => `<p>${l}</p>`).join("");

const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
};

export const at = (days: number, hours: number, minutes = 0) =>
  today() + days * day + hours * hour + minutes * 60_000;

export const mails = (): readonly DemoMail[] => [
  {
    id: "w1",
    account: "work",
    from: priya,
    subject: "Invitation: Q1 roadmap review",
    ago: 0.4 * hour,
    unread: true,
    html: para(
      "Hi team,",
      "Let's lock the Q1 roadmap before the holidays. Please bring your top three bets and anything blocked.",
      "Priya",
    ),
    invite: {
      uid: "roadmap-q1@harborlane.studio",
      title: "Q1 roadmap review",
      at: at(1, 10),
      minutes: 60,
      where: "Room 4 · Lighthouse",
      call: "https://teams.microsoft.com/l/meetup-join/harborlane-roadmap",
      rule: "",
      people: [priya, marco, leo, me.work],
    },
  },
  {
    id: "h1",
    account: "home",
    from: { name: "Cloudbox", address: "no-reply@cloudbox.app" },
    subject: "Your Cloudbox sign-in code",
    ago: 0.7 * hour,
    unread: true,
    html: para(
      "Use this code to finish signing in:",
      '<b style="font-size:28px;letter-spacing:4px">482913</b>',
      "It expires in 10 minutes. If this wasn't you, you can ignore this mail.",
    ),
  },
  {
    id: "w2",
    account: "work",
    from: marco,
    subject: "Re: Homepage redesign — final assets",
    ago: 1.3 * hour,
    unread: true,
    starred: true,
    html: para(
      "Sam — final exports are attached: hero in three crops, the new icon set and the type specimen.",
      "I nudged the hero gradient warmer like you asked. If it looks good I'll hand it to dev tomorrow morning.",
      "— Marco",
    ),
    file: { name: "homepage-final.zip", type: "application/zip", text: "assets" },
  },
  {
    id: "h2",
    account: "home",
    from: { name: "Skyway Air", address: "trips@skywayair.travel" },
    subject: "Your flight to Lisbon is confirmed",
    ago: 2.5 * hour,
    unread: true,
    html: para(
      "Booking reference <b>KX7Q2M</b>",
      "Sat 19 Dec · LHR 07:45 → LIS 10:20 · Seat 23A",
      "Check-in opens 24 hours before departure.",
    ),
  },
  {
    id: "h3",
    account: "home",
    from: jess,
    subject: "Invitation: Climbing at The Castle",
    ago: 3.1 * hour,
    unread: true,
    html: para("Saturday morning session? I booked the auto-belay wall for us 🧗", "Jess"),
    invite: {
      uid: "climb-sat@fernmail.net",
      title: "Climbing at The Castle",
      at: at(2, 9, 30),
      minutes: 120,
      where: "The Castle Climbing Centre, N4",
      call: "",
      rule: "",
      people: [jess, me.home],
    },
  },
  {
    id: "w3",
    account: "work",
    from: leo,
    subject: "Lunch Monday?",
    ago: 4 * hour,
    html: para(
      "The ramen place on Exmouth Market finally reopened. Monday 12:30? My treat for the launch help.",
    ),
  },
  {
    id: "w4",
    account: "work",
    from: { name: "Tracker", address: "notify@tracker.harborlane.studio" },
    subject: "3 issues assigned to you",
    ago: 5 * hour,
    html: para(
      "HL-412 Checkout button misaligned on Safari",
      "HL-418 Add dark mode to settings",
      "HL-421 Hero image loads twice",
    ),
  },
  {
    id: "h4",
    account: "home",
    from: mom,
    subject: "Photos from the weekend",
    ago: 7 * hour,
    html: para(
      "Hi sweetie, here are the photos from Sunday. Dad says the one with the dog is going on the fridge.",
      "Love, Mom",
    ),
    file: { name: "sunday-photos.zip", type: "application/zip", text: "photos" },
  },
  {
    id: "w5",
    account: "work",
    from: dana,
    subject: "Holiday schedule and office closure",
    ago: 22 * hour,
    html: para(
      "The studio is closed from Dec 24 to Jan 2. Please log your time off in the HR portal by Friday.",
      "Dana",
    ),
  },
  {
    id: "h5",
    account: "home",
    from: { name: "The Weekly Byte", address: "hello@weeklybyte.news" },
    subject: "Local-first software is having a moment",
    ago: 26 * hour,
    html: para(
      "This week: why apps are moving data back onto your own machine, sync engines compared, and a tiny CRDT you can read in one sitting.",
    ),
  },
  {
    id: "w6",
    account: "work",
    from: priya,
    subject: "Notes from the client call",
    ago: 28 * hour,
    html: para(
      "Quick recap: they loved the new onboarding, want the pricing page by Jan 15, and asked about an Android build.",
      "Action items are in the doc. Sam, can you own the pricing page?",
    ),
  },
  {
    id: "h6",
    account: "home",
    from: { name: "Corner Books", address: "orders@cornerbooks.shop" },
    subject: "Receipt for your order #20431",
    ago: 30 * hour,
    html: para("The Overstory — £12.99", "A Psalm for the Wild-Built — £10.99", "Total £23.98"),
  },
  {
    id: "w7",
    account: "work",
    from: marco,
    subject: "Type specimen v3",
    ago: 2 * day,
    html: para("Swapped the display face for something friendlier. Thoughts before I roll it out?"),
  },
  {
    id: "h7",
    account: "home",
    from: { name: "Harbor Credit Union", address: "statements@harborcu.bank" },
    subject: "Your December statement is ready",
    ago: 2.2 * day,
    html: para("Your statement for the period ending Dec 7 is ready to view in online banking."),
  },
  {
    id: "w8",
    account: "work",
    from: leo,
    subject: "Launch retro doc",
    ago: 3 * day,
    html: para("Started the retro doc. Add what went well and what didn't before Monday."),
  },
  {
    id: "h8",
    account: "home",
    from: jess,
    subject: "Re: Lisbon tips",
    ago: 3.5 * day,
    html: para(
      "Pastéis at Manteigaria, sunset at Miradouro da Senhora do Monte, and take tram 28 early before it gets packed!",
    ),
  },
  {
    id: "w9",
    account: "work",
    from: dana,
    subject: "Welcome our new designer, Ava",
    ago: 4 * day,
    html: para("Please give Ava a warm welcome. She joins the brand team on Monday."),
  },
  {
    id: "h9",
    account: "home",
    from: { name: "Parkside Dental", address: "care@parksidedental.care" },
    subject: "Reminder: cleaning on Friday",
    ago: 5 * day,
    html: para("See you Friday at 16:00. Reply C to confirm."),
  },
  {
    id: "s1",
    account: "work",
    folder: "sent",
    from: me.work,
    subject: "Re: Notes from the client call",
    ago: 27 * hour,
    html: para("Yes, I'll take the pricing page. Draft by next Wednesday."),
  },
];

export const events = (): readonly DemoEvent[] => [
  ...[0, 1, 4, 5, 6, 7, 8].map((d) => ({
    id: `standup-${d}`,
    account: "work" as const,
    calendar: "Work",
    title: "Studio standup",
    at: at(d, 9, 30),
    minutes: 15,
    call: "https://teams.microsoft.com/l/meetup-join/harborlane-standup",
    answer: "accepted" as const,
    repeats: true,
  })),
  {
    id: "roadmap",
    account: "work",
    calendar: "Work",
    title: "Q1 roadmap review",
    at: at(1, 10),
    minutes: 60,
    where: "Room 4 · Lighthouse",
    call: "https://teams.microsoft.com/l/meetup-join/harborlane-roadmap",
    uid: "roadmap-q1@harborlane.studio",
    answer: "needsAction",
  },
  {
    id: "crit",
    account: "work",
    calendar: "Work",
    title: "Design crit",
    at: at(0, 14),
    minutes: 45,
    where: "Studio floor",
    answer: "accepted",
  },
  {
    id: "oneone",
    account: "work",
    calendar: "Work",
    title: "1:1 Priya / Sam",
    at: at(0, 16, 30),
    minutes: 30,
    call: "https://teams.microsoft.com/l/meetup-join/harborlane-1on1",
    answer: "accepted",
    repeats: true,
  },
  {
    id: "lunch",
    account: "work",
    calendar: "Work",
    title: "Lunch with Leo",
    at: at(4, 12, 30),
    minutes: 60,
    where: "Ramen, Exmouth Market",
    answer: "tentative",
  },
  {
    id: "dentist",
    account: "home",
    calendar: "Personal",
    title: "Dentist",
    at: at(1, 16),
    minutes: 60,
    where: "Parkside Dental",
    mine: true,
  },
  {
    id: "climb",
    account: "home",
    calendar: "Personal",
    title: "Climbing at The Castle",
    at: at(2, 9, 30),
    minutes: 120,
    where: "The Castle Climbing Centre",
    uid: "climb-sat@fernmail.net",
    answer: "needsAction",
  },
  {
    id: "flight",
    account: "home",
    calendar: "Personal",
    title: "Flight to Lisbon · LHR → LIS",
    at: at(9, 7, 45),
    minutes: 155,
    mine: true,
  },
  {
    id: "holiday",
    account: "work",
    calendar: "Studio",
    title: "Studio closed",
    at: at(14, 0),
    minutes: 24 * 60,
    allDay: true,
    mine: true,
  },
];
