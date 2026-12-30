export function outputName(filename, usedNames = new Set()) {
  const stem = filename.replace(/\.pdf$/i, "") || "PDF";
  for (let index = 1; index <= 100000; index += 1) {
    const suffix = index === 1 ? "-pluma.pdf" : `-pluma-${index}.pdf`;
    let base = "";
    for (const character of stem) {
      if (utf8Length(base) + utf8Length(character) + utf8Length(suffix) > 240) break;
      base += character;
    }
    const candidate = `${base || "PDF"}${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  throw new Error("cannotSave");
}

function utf8Length(text) {
  return new TextEncoder().encode(text).length;
}
