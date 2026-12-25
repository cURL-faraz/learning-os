/** Such as "5 January": the day as its author wrote it, whatever the time zone. */
export const shownDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
