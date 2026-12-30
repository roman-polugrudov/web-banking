// A reply that announces a step but calls no tool (D223): "I'm sending
// ₪30 now." A reply with no call ends the run, so nothing would happen
// and the user would wait for it. Round 2's eval saw it twice in about 720
// strict runs, and wording did not end it, so the graph asks Claude again.
// It reads words, so it can miss one; a wrong hit costs one more call.
// It never decides about money: a transfer still needs a card and a yes.

// "I'm / I'll / let me", then at most a few small words, then the step.
// "I'm not sending" and "I can't send" don't match: the step must follow.
const ENGLISH = new RegExp(
  "\\b(?:I['’]m|I am|I['’]ll|I will|let me)\\s+" +
    '(?:(?:now|just|first|then|also|quickly|going to|go ahead and)\\s+)*' +
    '(?:send|transfer|pay|check|look|get|fetch|set(?:ting)? up|prepar|proceed)',
  'i',
);
// The same steps in Hebrew: "I am sending / checking", "I will send / check".
// No `\b`: it knows Latin letters only, so the spaces are named.
const HEBREW =
  /(?:^|[\s"“(,.])(?:אני (?:כבר |עכשיו )?(?:שולח|מעביר|בודק)(?:ת|ה)?|אשלח|אעביר|אבדוק|אני אשלח|אני אעביר|אני אבדוק)(?=$|[\s"”),.])/;

/** Whether `text` says that a step is being taken or comes next. */
export const announces = (text: string): boolean => ENGLISH.test(text) || HEBREW.test(text);
