export const origin = process.env.MAIL_URL || `http://127.0.0.1:${process.env.PORT || "6245"}`;

export const shared = !process.env.PORT && !process.env.MAIL_HOME;
