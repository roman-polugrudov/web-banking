// A reply that announces a step but calls no tool (D223): "I'm sending
// ₪30 now." A reply with no call ends the run, so nothing would happen
// and the user would wait for it. Round 2's eval saw it twice in about 720
// strict runs, and wording did not end it, so the graph asks Claude again.
// It reads words, so it can miss one; a wrong hit costs one more call,
// never the first reply: graph.ts keeps that when the second call fails.
// It never decides about money: a transfer still needs a card and a yes.

// "I'm / I'll / let me / I need to", then at most a few small words, then
// the step. "I'm not sending" and "I can't send" don't match: the step must
// follow. Nor does "give me the email and I'll send it", which waits for
// the user.
const SMALL = '(?:(?:now|just|first|then|also|quickly|currently|going to|about to|go ahead and)\\s+)*';
const STEP =
  '(?:send|transfer|pay|check|look|get|fetch|set(?:ting)? up|prepar|proceed|process|initiat|mak(?:e|ing) (?:the|this|your) (?:transfer|payment))';
const ENGLISH = [
  new RegExp(`\\b(?:I['’]m|I am|let me)\\s+${SMALL}${STEP}`, 'i'),
  new RegExp(`(?<!\\b(?:and|then) )\\b(?:I['’]ll|I will)\\s+${SMALL}${STEP}`, 'i'),
  /\bI(?:['’]ll)? (?:first )?need to (?:first )?check your\b/i,
  /(?:^|[.!:"]\s*)(?:sending|checking|transferring)\s/i, // "Sending ₪30 now."
];
// The same steps in Hebrew, never after "לא" ("not"). No `\b`: it knows
// Latin letters only, so what may stand around a word is named.
const HEBREW =
  /(?<=^|[\s"“(,.])(?<!לא )(?:(?:אני )?(?:כבר |עכשיו |רק )?(?:שולח|מעביר|בודק)(?:ת|ה)?|אני (?:הולך|הולכת|צריך|צריכה) (?:לשלוח|להעביר|לבדוק)|אני מבצע(?:ת)? את ההעברה|תן לי (?:רגע )?לבדוק|ו?(?:אשלח|אעביר|אבדוק))(?=$|[\s"”),.])/;

/** Whether `text` says that a step is being taken or comes next. */
export const announces = (text: string): boolean => ENGLISH.some((form) => form.test(text)) || HEBREW.test(text);
