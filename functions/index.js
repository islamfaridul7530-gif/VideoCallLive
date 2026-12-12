const admin = require("firebase-admin");
const {
  onCall,
  onRequest,
  HttpsError,
} = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

admin.initializeApp();

const db = admin.firestore();

const CASHFREE_APP_ID = defineSecret("CASHFREE_APP_ID");
const CASHFREE_SECRET_KEY = defineSecret("CASHFREE_SECRET_KEY");

const CASHFREE_BASE_URL = "https://sandbox.cashfree.com";
const CASHFREE_API_VERSION = "2025-01-01";

/*
 * Coin packages
 *
 * ₹15 = temporary TEST package.
 *
 * Normal packages:
 * ₹100  = 100 Coins
 * ₹200  = 220 Coins
 * ₹500  = 600 Coins
 * ₹1000 = 1300 Coins
 */

const COIN_PACKS = {
  "test_15": {
    amount: 15,
    coins: 300,
    test: true,
  },

  "pack_100": {
    amount: 100,
    coins: 100,
    test: false,
  },

  "pack_200": {
    amount: 200,
    coins: 220,
    test: false,
  },

  "pack_500": {
    amount: 500,
    coins: 600,
    test: false,
  },

  "pack_1000": {
    amount: 1000,
    coins: 1300,
    test: false,
  },
};


/*
 * Cashfree API headers
 */
function cashfreeHeaders() {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "x-api-version": CASHFREE_API_VERSION,
    "x-client-id": CASHFREE_APP_ID.value(),
    "x-client-secret": CASHFREE_SECRET_KEY.value(),
  };
}


/*
 * Get selected package
 */
function getPack(data) {
  const packId = String(data?.packId ?? "").trim();

  if (packId && COIN_PACKS[packId]) {
    return COIN_PACKS[packId];
  }

  const amount = Number(data?.amount);

  if (Number.isFinite(amount)) {
    const pack = Object.values(COIN_PACKS).find(
      (item) => item.amount === amount
    );

    return pack || null;
  }

  return null;
}


/*
 * Get customer phone
 */
function getCustomerPhone(request) {
  const fromData = String(
    request.data?.phone || ""
  ).replace(/\D/g, "");

  if (fromData.length >= 10) {
    return fromData.slice(-10);
  }

  const fromAuth = String(
    request.auth?.token?.phone_number || ""
  ).replace(/\D/g, "");

  if (fromAuth.length >= 10) {
    return fromAuth.slice(-10);
  }

  return "";
}


/*
 * Health check
 */
exports.healthCheck = onRequest(
  {
    region: "asia-south1",
  },
  (request, response) => {
    response
      .status(200)
      .send("VideoCallLive Firebase Functions working");
  }
);


/*
 * CREATE CASHFREE ORDER
 */
exports.createCashfreeOrder = onCall(
  {
    region: "asia-south1",
    secrets: [
      CASHFREE_APP_ID,
      CASHFREE_SECRET_KEY,
    ],
  },

  async (request) => {

    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "Please login first."
      );
    }

    const pack = getPack(request.data);

    if (!pack) {
      throw new HttpsError(
        "invalid-argument",
        "Invalid coin pack."
      );
    }

    const uid = request.auth.uid;

    const phone = getCustomerPhone(request);

    if (!phone) {
      throw new HttpsError(
        "invalid-argument",
        "Valid 10 digit phone number required."
      );
    }

    const orderId =
      "VCL_" +
      uid.substring(0, 8) +
      "_" +
      Date.now() +
      "_" +
      Math.random()
        .toString(36)
        .substring(2, 8);

    const orderRef = db
      .collection("paymentOrders")
      .doc(orderId);

    await orderRef.set({
      uid: uid,

      packId: String(
        request.data?.packId || pack.amount
      ),

      amount: pack.amount,

      coins: pack.coins,

      isTestPack: pack.test,

      status: "CREATED",

      environment: "sandbox",

      createdAt:
        admin.firestore.FieldValue.serverTimestamp(),
    });

    try {

      const response = await fetch(
        CASHFREE_BASE_URL + "/pg/orders",
        {
          method: "POST",

          headers: cashfreeHeaders(),

          body: JSON.stringify({

            order_id: orderId,

            order_amount: pack.amount,

            order_currency: "INR",

            customer_details: {
              customer_id: uid,
              customer_phone: phone,
            },

            order_note:
              pack.coins +
              " VideoCallLive Coins",

            order_tags: {
              uid: uid,

              pack_id: String(
                request.data?.packId ||
                pack.amount
              ),

              coins: String(pack.coins),

              test_pack: String(pack.test),
            },
          }),
        }
      );

      const result = await response.json();

      if (
        !response.ok ||
        !result.payment_session_id
      ) {

        console.error(
          "Cashfree create order error:",
          response.status,
          JSON.stringify(result)
        );

        await orderRef.update({
          status: "CREATE_FAILED",

          cashfreeResponse: result,

          updatedAt:
            admin.firestore.FieldValue.serverTimestamp(),
        });

        throw new HttpsError(
          "internal",
          "Unable to create Cashfree payment order."
        );
      }

      await orderRef.update({

        status: "CHECKOUT_READY",

        paymentSessionId:
          result.payment_session_id,

        updatedAt:
          admin.firestore.FieldValue.serverTimestamp(),
      });

      return {

        success: true,

        orderId: orderId,

        paymentSessionId:
          result.payment_session_id,

        amount: pack.amount,

        coins: pack.coins,

        isTestPack: pack.test,
      };

    } catch (error) {

      if (error instanceof HttpsError) {
        throw error;
      }

      console.error(
        "createCashfreeOrder failed:",
        error
      );

      await orderRef.update({

        status: "CREATE_FAILED",

        updatedAt:
          admin.firestore.FieldValue.serverTimestamp(),
      });

      throw new HttpsError(
        "internal",
        "Unable to create Cashfree payment order."
      );
    }
  }
);


/*
 * VERIFY CASHFREE PAYMENT
 */
exports.verifyCashfreePayment = onCall(
  {
    region: "asia-south1",

    secrets: [
      CASHFREE_APP_ID,
      CASHFREE_SECRET_KEY,
    ],
  },

  async (request) => {

    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "Please login first."
      );
    }

    const orderId = String(
      request.data?.orderId || ""
    ).trim();

    if (!orderId) {
      throw new HttpsError(
        "invalid-argument",
        "orderId is required."
      );
    }

    const orderRef = db
      .collection("paymentOrders")
      .doc(orderId);

    const orderSnap =
      await orderRef.get();

    if (!orderSnap.exists) {
      throw new HttpsError(
        "not-found",
        "Payment order not found."
      );
    }

    const order = orderSnap.data();

    if (order.uid !== request.auth.uid) {
      throw new HttpsError(
        "permission-denied",
        "This payment order belongs to another user."
      );
    }

    if (order.status === "PAID") {

      return {

        success: true,

        alreadyCredited: true,

        orderId: orderId,

        coins: Number(
          order.coins || 0
        ),
      };
    }

    try {

      const response = await fetch(

        CASHFREE_BASE_URL +
          "/pg/orders/" +
          encodeURIComponent(orderId) +
          "/payments",

        {
          method: "GET",

          headers: cashfreeHeaders(),
        }
      );

      const payments =
        await response.json();

      if (
        !response.ok ||
        !Array.isArray(payments)
      ) {

        console.error(
          "Cashfree verification error:",
          response.status,
          JSON.stringify(payments)
        );

        throw new HttpsError(
          "internal",
          "Unable to verify Cashfree payment."
        );
      }

      const successfulPayment = payments.find(payment =>
        payment.payment_status === "SUCCESS" &&
        String(payment.order_id) === orderId &&
        payment.payment_currency === "INR" &&
        Number.isFinite(Number(payment.payment_amount)) &&
        Math.round(Number(payment.payment_amount) * 100) === Math.round(Number(order.amount) * 100) &&
        Number(order.amount) > 0 &&
        String(payment.cf_payment_id || "").trim().length > 0
      );

      if (!successfulPayment && payments.some(p => p.payment_status === "SUCCESS")) {
        throw new HttpsError("failed-precondition", "Payment details do not match the original order.");
      }

      if (!successfulPayment) {

        const pendingPayment =
          payments.find(
            (payment) =>
              payment.payment_status ===
              "PENDING"
          );

        return {

          success: false,

          status: pendingPayment
            ? "PENDING"
            : "FAILED",

          orderId: orderId,

          coins: 0,
        };
      }

      const userRef = db
        .collection("users")
        .doc(request.auth.uid);

      await db.runTransaction(
        async (transaction) => {

          const freshOrderSnap =
            await transaction.get(
              orderRef
            );

          if (!freshOrderSnap.exists) {
            throw new HttpsError(
              "not-found",
              "Payment order not found."
            );
          }

          const freshOrder =
            freshOrderSnap.data();

          if (
            freshOrder.uid !==
            request.auth.uid
          ) {

            throw new HttpsError(
              "permission-denied",
              "This payment order belongs to another user."
            );
          }

          if (
            freshOrder.status ===
            "PAID"
          ) {
            return;
          }

          const userSnap =
            await transaction.get(
              userRef
            );

          const currentCoins =
            Number(
              userSnap.exists
                ? userSnap.data().coins || 0
                : 0
            );

          const coinsToAdd =
            Number(
              freshOrder.coins || 0
            );

          if (!Number.isSafeInteger(currentCoins) || currentCoins < 0 ||
              !Number.isSafeInteger(coinsToAdd) || coinsToAdd <= 0 ||
              !Number.isSafeInteger(currentCoins + coinsToAdd)) {
            throw new HttpsError("failed-precondition", "Invalid stored wallet values; contact support.");
          }
          const newCoins = currentCoins + coinsToAdd;

          transaction.set(

            userRef,

            {
              coins: newCoins,
              coinBalance: newCoins,

              updatedAt:
                admin.firestore.FieldValue
                  .serverTimestamp(),
            },

            {
              merge: true,
            }
          );

          transaction.update(

            orderRef,

            {
              status: "PAID",

              paymentId:
                successfulPayment
                  .cf_payment_id || null,

              paymentStatus:
                successfulPayment
                  .payment_status,

              paidAt:
                admin.firestore.FieldValue
                  .serverTimestamp(),

              updatedAt:
                admin.firestore.FieldValue
                  .serverTimestamp(),
            }
          );
        }
      );

      return {

        success: true,

        alreadyCredited: false,

        orderId: orderId,

        coins: Number(
          order.coins || 0
        ),
      };

    } catch (error) {

      if (error instanceof HttpsError) {
        throw error;
      }

      console.error(
        "verifyCashfreePayment failed:",
        error
      );

      throw new HttpsError(
        "internal",
        "Unable to verify Cashfree payment."
      );
    }
  }
);


/*
 * GET COIN BALANCE
 */
exports.getCoinBalance = onCall(
  {
    region: "asia-south1",
  },

  async (request) => {

    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "Please login first."
      );
    }

    const snap = await db
      .collection("users")
      .doc(request.auth.uid)
      .get();

    return {

      coins: Number(
        snap.exists
          ? snap.data().coins || 0
          : 0
      ),
    };
  }
);

/*
 * ADMIN ACCESS
 *
 * Only the owner's Firebase UID below can bootstrap the admin claim.
 * This UID is not a password or secret; it only identifies the owner account.
 */
const OWNER_ADMIN_UID = "cmnDofW7OcYP2FvTV2KA1uTARM22";

exports.bootstrapAdmin = onCall(
  {
    region: "asia-south1",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "Please login first."
      );
    }

    if (request.auth.uid !== OWNER_ADMIN_UID) {
      throw new HttpsError(
        "permission-denied",
        "Admin bootstrap is not available for this account."
      );
    }

    const owner = await admin.auth().getUser(OWNER_ADMIN_UID);
    await admin.auth().setCustomUserClaims(OWNER_ADMIN_UID,{...(owner.customClaims||{}),admin:true});

    return {
      success: true,
      admin: true,
      uid: OWNER_ADMIN_UID,
    };
  }
);

/*
 * Delete the authenticated user's app account and associated app-side data.
 * This operation is intentionally irreversible and requires an explicit confirmation.
 */
async function deleteDocumentsForQuery(query) {
  const snapshot = await query.get();
  for (const document of snapshot.docs) {
    await db.recursiveDelete(document.ref);
  }
}

async function deleteStoragePrefix(prefix) {
  try {
    await admin.storage().bucket().deleteFiles({ prefix });
  } catch (error) {
    if (Number(error.code) === 404) return;
    console.error("Account deletion storage cleanup failed for prefix " + prefix, error);
    throw new HttpsError("internal", "Stored photos could not be deleted. Please retry.");
  }
}

exports.deleteMyAccount = onCall(
  { region: "asia-south1", timeoutSeconds: 540, memory: "1GiB" },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Please sign in before deleting your account.");
    }
    if (request.data?.confirmation !== "DELETE") {
      throw new HttpsError("failed-precondition", "Explicit deletion confirmation is required.");
    }

    const uid = request.auth.uid;
    const provider = request.auth.token?.firebase?.sign_in_provider || "unknown";
    const authTime = Number(request.auth.token?.auth_time || 0);
    if (provider !== "anonymous" && (!authTime || Date.now() / 1000 - authTime > 15 * 60)) {
      throw new HttpsError(
        "failed-precondition",
        "For account safety, sign out and sign back in before deleting this account."
      );
    }

    // Delete stored user media first. If storage cleanup fails, keep the Auth account
    // so the owner can retry rather than reporting a false success.
    await deleteStoragePrefix("profilePhotos/" + uid + "/");
    await deleteStoragePrefix("creatorApplications/" + uid + "/");

    // Delete both current participant-indexed chats and legacy deterministic room
    // IDs from before the participants field was added. Account deletion is rare;
    // this bounded-purpose scan avoids leaving old messages under an orphaned room.
    const allChats = await db.collection("chats").get();
    const chatRefs = new Map();
    for (const chat of allChats.docs) {
      const participants = chat.get("participants");
      const idMatches = chat.id.startsWith(uid + "_") || chat.id.endsWith("_" + uid);
      if ((Array.isArray(participants) && participants.includes(uid)) || idMatches) {
        chatRefs.set(chat.ref.path, chat.ref);
      }
    }
    for (const ref of chatRefs.values()) await db.recursiveDelete(ref);

    const callQueries = await Promise.all([
      db.collection("calls").where("callerId", "==", uid).get(),
      db.collection("calls").where("receiverId", "==", uid).get(),
    ]);
    const callRefs = new Map();
    for (const snapshot of callQueries) {
      for (const document of snapshot.docs) callRefs.set(document.ref.path, document.ref);
    }
    for (const ref of callRefs.values()) await db.recursiveDelete(ref);

    await deleteDocumentsForQuery(
      db.collection("supportTickets").where("uid", "==", uid)
    );
    await deleteDocumentsForQuery(
      db.collection("paymentOrders").where("uid", "==", uid)
    );

    await db.recursiveDelete(db.collection("creatorApplications").doc(uid));
    await db.recursiveDelete(db.collection("privateUsers").doc(uid));
    await db.recursiveDelete(db.collection("users").doc(uid));

    try {
      await admin.auth().deleteUser(uid);
    } catch (error) {
      if (error.code !== "auth/user-not-found") {
        console.error("Account deletion Auth cleanup failed for UID " + uid, error);
        throw new HttpsError("internal", "App data was removed, but account closure did not finish. Please contact support.");
      }
    }

    return { success: true, deleted: true };
  }
);


// Push notifications for new one-to-one chat messages.
// The Android app stores FCM registration tokens in users/{uid}.fcmTokens.
const { onDocumentCreated } = require("firebase-functions/v2/firestore");

// While legacy clients may still update public tokens, prefer the current legacy
// record. Once public tokens are removed in the cutover, read the private record.
async function readNotificationTokens(uid) {
  const privateRef = db.collection("privateUsers").doc(uid);
  const publicRef = db.collection("users").doc(uid);
  const [publicSnap,privateSnap] = await Promise.all([publicRef.get(),privateRef.get()]);
  const {legacy,tokens} = require("./notification-tokens.cjs").selectNotificationTokens(
    publicSnap.get("fcmTokens"), privateSnap.get("fcmTokens"));
  return {source: legacy ? publicRef : privateRef,tokens};
}

exports.chatMessageNotification = onDocumentCreated(
  {
    document: "chats/{chatId}/messages/{messageId}",
    region: "asia-south1",
  },
  async (event) => {
    const message = event.data?.data();
    if (!message) return;
    const receiverId = String(message.receiverId || "");
    const senderId = String(message.senderId || "");
    const body = String(message.text || "").trim();
    if (!receiverId || !senderId || receiverId === senderId || !body ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(receiverId) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(senderId)) return;
    const [chat, senderBlock, receiverBlock] = await Promise.all([
      db.collection("chats").doc(event.params.chatId).get(),
      db.collection("users").doc(senderId).collection("blocked").doc(receiverId).get(),
      db.collection("users").doc(receiverId).collection("blocked").doc(senderId).get()
    ]);
    const participants = chat.get("participants");
    if (!Array.isArray(participants) || participants.length !== 2 ||
        !participants.includes(senderId) || !participants.includes(receiverId) ||
        senderBlock.exists || receiverBlock.exists) return;

    const {source: userRef,tokens} = await readNotificationTokens(receiverId);
    if (!tokens.length) return;

    const senderSnap = await db.collection("users").doc(senderId).get();
    const senderName = String(senderSnap.get("displayName") || "New message").slice(0, 80);
    const result = await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: senderName,
        body: body.length > 180 ? body.slice(0, 177) + "..." : body,
      },
      data: {
        type: "chat_message",
        chatId: String(event.params.chatId),
        senderId,
        receiverId,
      },
      android: {
        priority: "high",
        notification: { channelId: "chat_messages", sound: "default" },
      },
    });

    const invalid = [];
    result.responses.forEach((response, index) => {
      const code = response.error?.code || "";
      if (code.includes("registration-token-not-registered") ||
          code.includes("invalid-registration-token")) invalid.push(tokens[index]);
    });
    if (invalid.length) {
      await userRef.update({
        fcmTokens: admin.firestore.FieldValue.arrayRemove(...invalid),
      });
    }
  }
);


/*
 * One-time free welcome message to all currently-online female profiles.
 * The backend enforces the one-time limit transactionally; the client cannot reset it.
 */
exports.sendFreeOnlineFemaleHi = onCall(
  { region: "asia-south1" },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first.");
    const uid = request.auth.uid;
    const senderSnap = await db.collection("users").doc(uid).get();
    if (!senderSnap.exists || senderSnap.get("gender") !== "male") {
      throw new HttpsError("permission-denied", "This free welcome feature is for male accounts only.");
    }
    const claimRef = db.collection("privateUsers").doc(uid);
    const claim = await claimRef.get();
    if (claim.get("freeHiBroadcastUsed") === true) {
      throw new HttpsError("resource-exhausted", "Your one-time free Hi has already been used. Use paid messaging to continue.");
    }
    const now = Date.now();
    const online = await db.collection("users")
      .where("gender", "==", "female")
      .where("online", "==", true)
      .limit(200).get();
    const candidates = online.docs.filter(d => d.id !== uid &&
      typeof d.get("lastSeenAt") === "number" && now - d.get("lastSeenAt") < 90000);
    const checked = await Promise.all(candidates.map(async d => {
      const [a,b] = await Promise.all([senderSnap.ref.collection("blocked").doc(d.id).get(),d.ref.collection("blocked").doc(uid).get()]);
      return a.exists || b.exists ? null : d;
    }));
    const recipients = checked.filter(Boolean);
    if (!recipients.length) throw new HttpsError("failed-precondition", "No available female users are online right now.");
    const senderName = String(senderSnap.get("displayName") || "Someone").slice(0, 80);
    const batch = db.batch();
    const messageRefs = [];
    for (const recipient of recipients) {
      const ids = [uid, recipient.id].sort();
      const chatId = ids[0] + "_" + ids[1];
      const chatRef = db.collection("chats").doc(chatId);
      const messageRef = chatRef.collection("messages").doc();
      batch.set(chatRef, {
        participants: ids, updatedAt: now, lastText: "Hi 👋",
        lastSenderId: uid, unreadCounts: { [recipient.id]: admin.firestore.FieldValue.increment(1) }
      }, { merge: true });
      batch.set(messageRef, {
        senderId: uid, receiverId: recipient.id, text: "Hi 👋",
        createdAt: now, type: "text", source: "free_welcome_broadcast"
      });
      messageRefs.push({ uid: recipient.id, ref: recipient.ref });
    }
    batch.set(claimRef, { freeHiBroadcastUsed: true, freeHiBroadcastAt: admin.firestore.FieldValue.serverTimestamp(), freeHiBroadcastCount: recipients.length }, { merge: true });
    await batch.commit();
    const tokenSnaps = await Promise.all(messageRefs.map(x => readNotificationTokens(x.uid)));
    const sendJobs = [];
    for (let i = 0; i < tokenSnaps.length; i++) {
      const tokens = tokenSnaps[i].tokens;
      if (Array.isArray(tokens) && tokens.length) {
        sendJobs.push(admin.messaging().sendEachForMulticast({
          tokens: [...new Set(tokens.filter(t => typeof t === "string" && t.length > 20))],
          notification: { title: senderName, body: "Hi 👋" },
          data: { type: "chat_message", senderId: uid, receiverId: messageRefs[i].uid,
            chatId: [uid, messageRefs[i].uid].sort().join("_") },
          android: { priority: "high", notification: { channelId: "chat_messages", sound: "default" } }
        }));
      }
    }
    await Promise.all(sendJobs);
    return { success: true, sentCount: recipients.length, oneTimeFreeUsed: true };
  }
);


const FREE_GIFTS = ["kiss","rose","teddy","lipstick","bouquet","diamond","watch","crown","car"];
const IMPRESSIONS = ["Beautiful Smile","Sweet Voice","Friendly","Funny","Beautiful Eyes","Stylish","Good Listener","Talented","Kind Hearted","Cute"];
exports.sendFreeProfileReaction = onCall({region:"asia-south1"}, async request => {
  if (!request.auth) throw new HttpsError("unauthenticated","Login required");
  const uid=request.auth.uid, target=request.data?.targetUid, kind=request.data?.kind, item=request.data?.item;
  if(typeof target!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(target) || target===uid ||
     !(kind==="gift"?FREE_GIFTS:kind==="impression"?IMPRESSIONS:[]).includes(item))
    throw new HttpsError("invalid-argument","Invalid reaction");
  const callId=request.data?.callId;
  if(kind==="impression"){
    if(typeof callId!=="string"|| !/^[A-Za-z0-9_-]{1,128}$/.test(callId)) throw new HttpsError("invalid-argument","Call required");
    const call=await db.collection("calls").doc(callId).get();
    const c=call.data();
    if(!c||c.status!=="ended"||!c.answerSdp||!((c.callerId===uid&&c.receiverId===target)||(c.receiverId===uid&&c.callerId===target))) throw new HttpsError("failed-precondition","An ended answered call is required");
  }
  const sender=db.collection("users").doc(uid), receiver=db.collection("users").doc(target);
  const day=new Date().toISOString().slice(0,10);
  const quota=sender.collection("reactionLimits").doc(day);
  const vote=receiver.collection("reactionVotes").doc(uid+"_"+kind+"_"+item);
  const stats=receiver.collection("reactionStats").doc(kind);
  await db.runTransaction(async tx=>{
    const [a,b,c,d,q,v]=await Promise.all([tx.get(sender),tx.get(receiver),tx.get(sender.collection("blocked").doc(target)),tx.get(receiver.collection("blocked").doc(uid)),tx.get(quota),tx.get(vote)]);
    if(!a.exists||!b.exists||c.exists||d.exists) throw new HttpsError("permission-denied","Reaction unavailable");
    if(kind==="impression"&&v.exists) throw new HttpsError("already-exists","Already selected");
    const used=q.get("count")||0;
    if(used>=20) throw new HttpsError("resource-exhausted","Daily reaction limit reached");
    tx.set(quota,{count:used+1},{merge:true});
    if(kind==="impression") tx.set(vote,{createdAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.set(stats,{[item]:admin.firestore.FieldValue.increment(1)},{merge:true});
  });
  return {success:true};
});


/* Private creator application: the client face check is advisory, not proof of identity. */
exports.submitCreatorApplication = onCall({region:"asia-south1"}, async request => {
  const uid=request.auth?.uid;
  if(!uid || !request.auth.token.phone_number || uid===OWNER_ADMIN_UID)
    throw new HttpsError("permission-denied","Verified phone account required");
  const name=String(request.data?.name||"").trim(), country=String(request.data?.country||"").trim(),
        bio=String(request.data?.bio||"").trim(), age=request.data?.age;
  if(!name||name.length>100||!country||country.length>100||!bio||bio.length>1000||
     !Number.isInteger(age)||age<18||age>100)
    throw new HttpsError("invalid-argument","Invalid creator application");
  const path="creatorApplications/"+uid+"/selfie.jpg";
  const [exists]=await admin.storage().bucket().file(path).exists();
  if(!exists) throw new HttpsError("failed-precondition","Selfie required");
  const pub=db.collection("users").doc(uid), priv=db.collection("creatorApplications").doc(uid);
  await db.runTransaction(async tx=>{
    const [u,p]=await Promise.all([tx.get(pub),tx.get(priv)]);
    if(!u.exists||u.get("gender")!=="female")throw new HttpsError("permission-denied","Creator account required");
    const status=p.exists?p.get("creatorApplicationStatus"):u.get("creatorApplicationStatus");
    if(["pending","approved"].includes(status))
       throw new HttpsError("failed-precondition","Application already submitted");
    tx.set(priv,{creatorName:name,creatorAge:age,country,creatorBio:bio,creatorSelfiePath:path,
      creatorFaceDetected:false,creatorApplicationStatus:"pending",creatorApplicationSubmittedAt:admin.firestore.FieldValue.serverTimestamp()});
    tx.update(pub,{creatorApplicationStatus:"pending",creatorStatus:"pending",creatorApproved:false});
  });
  return {success:true};
});
exports.reviewCreatorApplication = onCall({region:"asia-south1"}, async request=>{
  if(request.auth?.uid!==OWNER_ADMIN_UID || request.auth.token.admin!==true)
    throw new HttpsError("permission-denied","Admin access required");
  const uid=request.data?.uid,status=request.data?.status;
  if(typeof uid!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||uid===OWNER_ADMIN_UID||
     !["approved","rejected"].includes(status))throw new HttpsError("invalid-argument","Invalid review");
  const priv=db.collection("creatorApplications").doc(uid),pub=db.collection("users").doc(uid);
  await db.runTransaction(async tx=>{
    const [p,u]=await Promise.all([tx.get(priv),tx.get(pub)]);
    if(!p.exists||!u.exists||!["pending","legacy_review_required"].includes(p.get("creatorApplicationStatus")))
      throw new HttpsError("failed-precondition","Reviewable application required");
    if(status==="approved"){
      // Legacy entries must be resubmitted rather than treating historical client data as verified.
      if(p.get("creatorApplicationStatus")!=="pending" ||
         p.get("creatorSelfiePath")!=="creatorApplications/"+uid+"/selfie.jpg" ||
         !Number.isInteger(p.get("creatorAge"))||p.get("creatorAge")<18)
        throw new HttpsError("failed-precondition","A new complete verification is required before approval");
      const user=await admin.auth().getUser(uid);
      if(!user.phoneNumber)throw new HttpsError("failed-precondition","Verified phone account required");
      const [exists]=await admin.storage().bucket().file("creatorApplications/"+uid+"/selfie.jpg").exists();
      if(!exists)throw new HttpsError("failed-precondition","Verification selfie missing");
    }
    const stamp=admin.firestore.FieldValue.serverTimestamp();
    tx.update(priv,{creatorApplicationStatus:status,creatorApplicationReviewedAt:stamp});
    tx.update(pub,{creatorApplicationStatus:status,creatorStatus:status,creatorApproved:status==="approved",creatorApplicationReviewedAt:stamp});
  });
  return {success:true};
});
