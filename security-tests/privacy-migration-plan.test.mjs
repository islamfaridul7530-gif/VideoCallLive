import test from "node:test";
import assert from "node:assert/strict";
import helper from "../functions/privacy-migration-plan.cjs";
const {prepareLegacyCopies}=helper;
const tok="a".repeat(40);
test("copy backed-up device tokens without changing wallet",()=>{
 const r=prepareLegacyCopies({fcmTokens:[tok],coins:50},{v94LegacyDeviceCopy:[tok]},null,false);
 assert.deepEqual(r.device,[tok]);assert.equal(r.conflicts,0);assert.equal(r.creator,null);assert.equal("coins" in r,false);
});
test("changed token source and destination are conflicts",()=>{
 assert.equal(prepareLegacyCopies({fcmTokens:[tok]},{v94LegacyDeviceCopy:[]},null,false).conflicts,1);
 assert.equal(prepareLegacyCopies({fcmTokens:[tok]},{v94LegacyDeviceCopy:[tok],fcmTokens:[]},null,false).conflicts,1);
});
test("legacy pending creator with confirmed object can be reviewed",()=>{
 const d={creatorAge:25,creatorSelfiePath:"creatorApplications/example/selfie.jpg",creatorApplicationStatus:"pending",creatorFaceDetected:true};
 const r=prepareLegacyCopies(d,{v94LegacyCreatorCopy:d},null,true);
 assert.equal(r.creator.creatorApplicationStatus,"pending");assert.equal(r.creator.creatorFaceDetected,false);
});
test("missing selfie or legacy approval does not grant approval",()=>{
 for(const status of ["pending","approved"]){
  const d={creatorAge:25,creatorApplicationStatus:status,creatorApproved:true};
  const r=prepareLegacyCopies(d,{v94LegacyCreatorCopy:d},null,false);
  assert.equal(r.creator.creatorApplicationStatus,"legacy_review_required");assert.equal(r.reviewRequired,true);assert.equal("creatorApproved" in r.creator,false);
 }
});
test("never replace a pre-existing creator destination",()=>{
 const d={creatorAge:25};const r=prepareLegacyCopies(d,{v94LegacyCreatorCopy:d},{creatorApplicationStatus:"approved"},true);
 assert.equal(r.creator,null);assert.equal(r.conflicts,1);
});
