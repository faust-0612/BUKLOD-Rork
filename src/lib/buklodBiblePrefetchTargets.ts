/** Pure, bounded lookahead for offline My Bible reading. */
export type BibleBookForPrefetch = {
  book_no: number | string;
  chapter_count: number | string;
};

export type BibleChapterTarget = {
  bookNo: number;
  chapterNo: number;
};

export function nextBibleChapterTargets(
  books: BibleBookForPrefetch[],
  bookNo: number,
  chapterNo: number,
  count = 2,
): BibleChapterTarget[] {
  const ordered = books
    .map(book => ({
      bookNo: Number(book.book_no),
      chapterCount: Number(book.chapter_count),
    }))
    .filter(book =>
      Number.isSafeInteger(book.bookNo) && book.bookNo > 0 &&
      Number.isSafeInteger(book.chapterCount) && book.chapterCount > 0)
    .sort((a, b) => a.bookNo - b.bookNo);
  const index = ordered.findIndex(book => book.bookNo === bookNo);
  if (index < 0 || !Number.isSafeInteger(chapterNo) ||
      chapterNo < 1 || chapterNo > ordered[index].chapterCount) return [];
  const result: BibleChapterTarget[] = [];
  let currentBook = index;
  let currentChapter = chapterNo;
  for (let i = 0; i < Math.max(0, Math.min(3, Math.floor(count))); i++) {
    if (currentChapter < ordered[currentBook].chapterCount) {
      currentChapter += 1;
    } else if (currentBook + 1 < ordered.length) {
      currentBook += 1;
      currentChapter = 1;
    } else {
      break;
    }
    result.push({ bookNo: ordered[currentBook].bookNo, chapterNo: currentChapter });
  }
  return result;
}

/** Include intermediate chapters in a dated assignment, with bounded download.
 * If catalog metadata is absent or the range is invalid, keep exact endpoints. */
export function bibleAssignmentChapterTargets(
  books: BibleBookForPrefetch[], start: BibleChapterTarget, end: BibleChapterTarget,
): BibleChapterTarget[] {
  const same = (a: BibleChapterTarget, b: BibleChapterTarget) => a.bookNo === b.bookNo && a.chapterNo === b.chapterNo;
  if (same(start, end)) return [start];
  const ordered = books.map(book => ({ bookNo: Number(book.book_no), chapterCount: Number(book.chapter_count) }))
    .filter(book => Number.isSafeInteger(book.bookNo) && book.bookNo > 0 && Number.isSafeInteger(book.chapterCount) && book.chapterCount > 0)
    .sort((a, b) => a.bookNo - b.bookNo);
  const first = ordered.findIndex(book => book.bookNo === start.bookNo);
  const last = ordered.findIndex(book => book.bookNo === end.bookNo);
  if (first < 0 || last < first || !Number.isSafeInteger(start.chapterNo) || !Number.isSafeInteger(end.chapterNo) ||
      start.chapterNo < 1 || end.chapterNo < 1 || start.chapterNo > ordered[first].chapterCount ||
      end.chapterNo > ordered[last].chapterCount || (first === last && end.chapterNo < start.chapterNo)) return [start, end];
  const targets: BibleChapterTarget[] = [];
  for (let i = first; i <= last; i++) {
    const lo = i === first ? start.chapterNo : 1;
    const hi = i === last ? end.chapterNo : ordered[i].chapterCount;
    for (let n = lo; n <= hi; n++) {
      if (targets.length === 29) return [...targets, end];
      targets.push({ bookNo: ordered[i].bookNo, chapterNo: n });
    }
  }
  return targets;
}
