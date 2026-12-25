/** Postgres takes no zero character, and no half of a surrogate pair in JSON. What a learner types, runs or prints can hold both. */
export const storable = (text: string) => text.toWellFormed().replaceAll("\0", "\uFFFD");
