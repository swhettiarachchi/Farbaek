/**
 * The keys the surveyor's "keep as drawn" and "keep as surveyed" answers are saved under, as the server takes them: one pattern, shared by
 * the action that saves an answer and the tests that check every finding's key fits it (stage 315 review: a new kind of key the action
 * didn't know left a doubt that couldn't be answered).
 */
export const KEEP_KEY = /^(?:(?:dup|leg):[0-9a-f:|-]{36,120}|sketch:r\d{1,3}|x?check:[impwk]\d{1,3}|ink:i\d{1,3}|place:\d{1,2}|sketch:job|left:l\d{1,3}|join:[^\s|+]{1,32}\|[^\s|+]{1,32}(?:\+[^\s|+]{1,32}\|[^\s|+]{1,32}){0,5}|clitch:[0-9a-f-]{36}\|[0-9a-f-]{36}|drawn:[A-Za-z0-9_-]{1,40}:[0-9a-f]{16}|oldfig:[0-9a-f]{16})$/;
