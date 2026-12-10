"use strict";
// Pure helper: do not revive stale private copies while a legacy client still writes.
function selectNotificationTokens(publicTokens, privateTokens) {
  const legacy = Array.isArray(publicTokens);
  const values = legacy ? publicTokens : privateTokens;
  const tokens = Array.isArray(values)
    ? [...new Set(values.filter(t => typeof t === "string" && t.length > 20 && t.length <= 4096))].slice(0, 500)
    : [];
  return {legacy,tokens};
}
module.exports={selectNotificationTokens};
