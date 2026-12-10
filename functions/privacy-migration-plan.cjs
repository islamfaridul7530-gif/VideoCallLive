"use strict";
const {isDeepStrictEqual}=require("node:util");
const {selectNotificationTokens}=require("./notification-tokens.cjs");
const has=(d,k)=>Object.prototype.hasOwnProperty.call(d,k);
const fields=["creatorName","creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt","creatorApplicationStatus","creatorStatus","creatorApproved","creatorApplicationReviewedAt"];
const triggers=["creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt"];
function prepareLegacyCopies(publicData,privateData,creatorData,verifiedSelfie) {
  const out={device:null,creator:null,conflicts:0,reviewRequired:false};
  if(has(publicData,"fcmTokens")){
    const raw=publicData.fcmTokens;
    if(!Array.isArray(raw)||!isDeepStrictEqual(raw,privateData.v94LegacyDeviceCopy))out.conflicts++;
    else {
      const {tokens}=selectNotificationTokens(raw,undefined);
      if(!has(privateData,"fcmTokens"))out.device=tokens;
      else if(!isDeepStrictEqual(privateData.fcmTokens,tokens))out.conflicts++;
    }
  }
  if(triggers.some(k=>has(publicData,k))){
    const source=Object.fromEntries(fields.filter(k=>has(publicData,k)).map(k=>[k,publicData[k]]));
    if(!isDeepStrictEqual(source,privateData.v94LegacyCreatorCopy)){out.conflicts++;return out;}
    const legacyStatus=typeof publicData.creatorApplicationStatus==="string"?publicData.creatorApplicationStatus:
      typeof publicData.creatorStatus==="string"?publicData.creatorStatus:"unknown";
    // A historical client-controlled approval is not accepted as proof of verification.
    const reviewable=verifiedSelfie&&legacyStatus==="pending";
    out.reviewRequired=!reviewable;
    const record={legacyApplicationStatus:legacyStatus,creatorApplicationStatus:reviewable?"pending":"legacy_review_required",
      creatorFaceDetected:false,migrationSource:"v94_legacy_unverified"};
    for(const k of ["creatorName","creatorAge","creatorBio","creatorApplicationSubmittedAt"])if(has(source,k))record[k]=source[k];
    if(typeof publicData.country==="string")record.country=publicData.country;
    if(verifiedSelfie)record.creatorSelfiePath=source.creatorSelfiePath;
    if(creatorData){if(!isDeepStrictEqual(creatorData,record))out.conflicts++;return out;}
    out.creator=record;
  }
  return out;
}
module.exports={prepareLegacyCopies};
