import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-forivox-security",
  firestore: { rules: readFileSync("firestore.rules", "utf8") }
});
try {
  await env.withSecurityRulesDisabled(async ctx => {
    const db=ctx.firestore();
    await setDoc(doc(db,"users","alice"),{displayName:"Alice",coins:100,coinBalance:100});
    await setDoc(doc(db,"users","bob"),{displayName:"Bob"});
    await setDoc(doc(db,"chats","alice_bob"),{participants:["alice","bob"]});
    await setDoc(doc(db,"chats","alice_bob","messages","m1"),{senderId:"alice",text:"hello"});
    await setDoc(doc(db,"paymentOrders","order1"),{uid:"alice",status:"CREATED"});
    await setDoc(doc(db,"users","bob","reactionStats","gift"),{rose:1});
    await setDoc(doc(db,"creatorApplications","alice"),{creatorApplicationStatus:"pending",creatorSelfiePath:"creatorApplications/alice/selfie.jpg"});
    await setDoc(doc(db,"privateUsers","alice"),{testPrivateField:"private"});
  });
  const alice=env.authenticatedContext("alice").firestore();
  const bob=env.authenticatedContext("bob").firestore();
  const mallory=env.authenticatedContext("mallory").firestore();
  const anon=env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon,"users","alice")));
  await assertSucceeds(updateDoc(doc(alice,"users","alice"),{displayName:"Alice Updated"}));
  for (const field of ["coins","coinBalance","earnings","creatorEarnings","walletBalance","withdrawableBalance","admin","isAdmin","role","creatorApproved","creatorStatus","creatorApplicationStatus"]) {
    await assertFails(updateDoc(doc(alice,"users","alice"),{[field]:1}));
  }
  await assertFails(setDoc(doc(mallory,"users","mallory"),{displayName:"Mallory",coins:99999}));
  await assertFails(setDoc(doc(mallory,"users","mallory"),{displayName:"Mallory",isAdmin:true}));
  await assertSucceeds(setDoc(doc(mallory,"users","mallory"),{displayName:"Mallory"}));
  await assertFails(updateDoc(doc(bob,"users","alice"),{displayName:"Changed"}));
  await assertSucceeds(getDoc(doc(alice,"chats","alice_bob","messages","m1")));
  await assertFails(getDoc(doc(mallory,"chats","alice_bob","messages","m1")));
  await assertFails(getDoc(doc(bob,"paymentOrders","order1")));
  await assertFails(updateDoc(doc(alice,"paymentOrders","order1"),{status:"PAID"}));
  await assertFails(updateDoc(doc(alice,"users","bob","reactionStats","gift"),{rose:999}));
  await assertSucceeds(setDoc(doc(bob,"users","bob","blocked","alice"),{displayName:"Alice"}));
  await assertFails(setDoc(doc(alice,"chats","alice_bob","messages","m2"),{senderId:"alice",text:"blocked"}));
  await assertSucceeds(getDoc(doc(alice,"creatorApplications","alice")));
  await assertFails(getDoc(doc(bob,"creatorApplications","alice")));
  await assertFails(getDoc(doc(anon,"creatorApplications","alice")));
  await assertFails(updateDoc(doc(alice,"creatorApplications","alice"),{creatorApplicationStatus:"approved"}));
  await assertSucceeds(getDoc(doc(alice,"privateUsers","alice")));
  await assertFails(getDoc(doc(bob,"privateUsers","alice")));
  await assertFails(updateDoc(doc(alice,"users","alice"),{bankAccountNumber:"123"}));
  await assertFails(updateDoc(doc(alice,"users","alice"),{creatorSelfiePath:"test"}));
  for (const field of ["fcmTokens","email","mobile","mobileNumber","accountHolderName","upiId"]) {
    await assertFails(updateDoc(doc(alice,"users","alice"),{[field]:"test"}));
  }
  console.log("Security rule regression assertions passed");
} finally { await env.cleanup(); }
