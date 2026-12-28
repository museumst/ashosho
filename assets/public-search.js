function normalize(value) {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s._/-]/g, "");
}

export function searchTerms(value) {
  return value.trim().split(/\s+/).map(normalize).filter(Boolean);
}

export function matchesText(text, terms) {
  if (!terms.length) return true;
  const normalized = normalize(text);
  return terms.every((term) => normalized.includes(term));
}

export function photoCaption(photo) {
  const [date, time] = (photo.takenAt || "").split("T");
  const takenAt = date ? `${date.replace(/-/g, ".")} ${time || ""}`.trim() : "";
  return [takenAt, photo.place].filter(Boolean).join(" · ");
}

export function matchesPhoto(photo, terms) {
  return matchesText([photo.searchText, photoCaption(photo), ...(photo.tags || [])].join(" "), terms);
}

export function comparePhotos(a, b) {
  return (b.takenAt || "").slice(0, 7).localeCompare((a.takenAt || "").slice(0, 7))
    || (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
}
