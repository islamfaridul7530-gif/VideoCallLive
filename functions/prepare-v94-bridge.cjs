"use strict";
// Temporary compatibility bridge: retain every existing permission except
// add owner-scoped reads of the server-managed private records.
const {readFileSync,writeFileSync}=require("node:fs");
const {execFileSync}=require("node:child_process");
const base=execFileSync("git",["show","origin/main:firestore.rules"],{encoding:"utf8"});
const marker="    // Deny all other documents unless a specific rule above permits access.";
if(base.split(marker).length!==2||base.includes("match /privateUsers/")||base.includes("match /creatorApplications/"))
  throw Error("Main rules changed; refuse to generate an unreviewed bridge");
const addition=`    // V94 compatibility bridge. Existing clients retain their legacy access.
    function privateReviewer() {
      return isOwnerAdmin() && request.auth.token.keys().hasAll(['admin'])
        && request.auth.token.admin == true;
    }
    match /creatorApplications/{uid} {
      allow get: if isSelf(uid) || privateReviewer();
      allow list: if privateReviewer();
      allow write: if false;
    }
    match /privateUsers/{uid} {
      allow get: if isSelf(uid);
      allow list, write: if false;
    }

`;
const bridge=base.replace(marker,addition+marker);
writeFileSync("firestore.bridge.rules",bridge);
writeFileSync("firebase.bridge.json",JSON.stringify({firestore:{rules:"firestore.bridge.rules"}},null,2));
writeFileSync("firestore.bridge.base.rules",base);
console.log("Bridge prepared; legacy permissions unchanged.");
