/** "Do this one last." is no name for a section. A question can be: "What is soil?" */
export const isSentence = (text: string) => /[.!。]$/.test(text);

/** "In this part you learn:" announces what follows, while "Basics:" names it. */
export const isIntroduction = (text: string) => text.endsWith(":") && text.split(/\s+/, 3).length === 3;
