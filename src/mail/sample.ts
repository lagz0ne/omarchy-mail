export const hour = 3_600_000;

export const sample = [
  {
    from: "Linh Trần",
    subject: "Re: Lịch họp tuần sau — chốt giờ nhé",
    t: "meet",
    ago: 1,
    unread: true,
  },
  {
    from: "Linh Trần",
    subject: "Lịch họp tuần sau — chốt giờ nhé",
    t: "meet",
    ago: 2,
    unread: false,
  },
  {
    from: "Studio Paper",
    subject: "Quarterly plan, final draft",
    t: "plan",
    ago: 3,
    unread: false,
  },
  { from: "GitHub", subject: "Run failed: main is red", t: "run", ago: 26, unread: true },
  { from: "Bank", subject: "Your November statement is ready", t: "bank", ago: 216, unread: false },
] as const;
