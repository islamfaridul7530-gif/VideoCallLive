"use strict";
// Fail closed if production rules have drifted from main. Do not print rules or tokens.
const admin=require("firebase-admin");
const fs=require("node:fs");
const project="videocalllive-bcd7c";
if(process.env.GOOGLE_CLOUD_PROJECT!==project)throw Error("Project mismatch");
async function main(){
 const credential=admin.credential.applicationDefault();
 const {access_token}=await credential.getAccessToken();
 async function get(path){
  const r=await fetch("https://firebaserules.googleapis.com/v1/"+path,{headers:{Authorization:"Bearer "+access_token}});
  if(!r.ok)throw Error("Rules preflight HTTP "+r.status);
  return r.json();
 }
 const release=await get("projects/"+project+"/releases/cloud.firestore");
 if(typeof release.rulesetName!=="string"||!release.rulesetName.startsWith("projects/"+project+"/rulesets/"))throw Error("Unexpected ruleset");
 const rules=await get(release.rulesetName);
 if(!Array.isArray(rules.source?.files)||rules.source.files.length!==1)throw Error("Unexpected rule source layout");
 const normalize=s=>s.replace(/\r\n/g,"\n").split("\n").map(l=>l.trimEnd()).join("\n").trim();
 const active=normalize(rules.source.files[0].content);
 const base=normalize(fs.readFileSync("../firestore.bridge.base.rules","utf8"));
 const bridge=normalize(fs.readFileSync("../firestore.bridge.rules","utf8"));
 if(active!==base&&active!==bridge)throw Error("Live rules differ from main and approved bridge; stop deployment");
 console.log("Live Firestore baseline verified.");
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
