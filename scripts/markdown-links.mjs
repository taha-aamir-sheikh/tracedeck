// Finds the links in Markdown text that a reader sees: not those in HTML comments or code blocks.
const withoutComments = (text) => {
  // Repeat until stable, so a comment cut out of another one cannot leave a new "<!--" behind.
  for (let previous; previous !== text;) {
    previous = text;
    text = text.replace(/<!--[\s\S]*?-->/g, "");
  }
  return text;
};

export const linksIn = (text) => {
  const visible = withoutComments(text).replace(/```[\s\S]*?```/g, "");
  return [
    ...visible.matchAll(/\]\(([^)\s]+)\)/g),
    ...visible.matchAll(/^\[[^\]]+\]:\s*(\S+)/gm),
    ...visible.matchAll(/<(https?:\/\/[^>]+)>/g),
  ].map(([, link]) => link);
};
