"use strict";

/* =========================================================
   FIREBASE SOZLAMALARI
   Quyidagi qiymatlarni Firebase Console -> Project settings ->
   General -> Your apps -> SDK setup and configuration dan oling.
   DIQQAT: bu fayl brauzerda ishlaydi, maxfiy kalit qo'ymang.
   ========================================================= */
 const FIREBASE_CONFIG = {
    apiKey: "AIzaSyAUB0A0WMymfig93oo52OpRSpNtcAU91V8",
    authDomain: "ustoztopangren.firebaseapp.com",
    projectId: "ustoztopangren",
    storageBucket: "ustoztopangren.firebasestorage.app",
    messagingSenderId: "606409384686",
    appId: "1:606409384686:web:bc8ae8029bbf7daebc89ff",
    measurementId: "G-HY2PVSQWTP"
  };

const firebaseReady =
  typeof firebase !== "undefined" &&
  !FIREBASE_CONFIG.apiKey.includes("YOUR_API_KEY") &&
  !FIREBASE_CONFIG.projectId.includes("YOUR_PROJECT_ID");

let fbAuth = null;
let fbDb = null;
let fvTimestamp = null;

if (firebaseReady) {
  firebase.initializeApp(FIREBASE_CONFIG);
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
  fvTimestamp = firebase.firestore.FieldValue.serverTimestamp();
}

function now() {
  return fvTimestamp;
}

function iso(v) {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  return v;
}

function byNewest(a, b) {
  const x = a.created_at ? new Date(a.created_at).getTime() : 0;
  const y = b.created_at ? new Date(b.created_at).getTime() : 0;
  return y - x;
}

function dbError(error) {
  const msg = error && error.message ? error.message : "Baza bilan aloqa xatosi";
  const e = new Error(msg);
  e.code = error ? error.code : undefined;
  return e;
}

function needUser() {
  if (!fbAuth || !fbAuth.currentUser) throw new Error("Avval Google bilan kiring");
  return fbAuth.currentUser.uid;
}

function wrapUser(u) {
  return {
    id: u.uid,
    email: u.email || "",
    user_metadata: {
      full_name: u.displayName || "",
      name: u.displayName || "",
      avatar_url: u.photoURL || "",
      picture: u.photoURL || ""
    }
  };
}

function wrapSession(u) {
  return u ? { user: wrapUser(u) } : null;
}

function profileOut(id, data) {
  return {
    ...data,
    id,
    created_at: iso(data.created_at),
    updated_at: iso(data.updated_at)
  };
}

function tutorOut(id, data) {
  return {
    ...data,
    id,
    phone: data.phone || "",
    created_at: iso(data.created_at),
    updated_at: iso(data.updated_at),
    removed_at: iso(data.removed_at),
    tutor_contacts: data.phone ? [{ phone: data.phone }] : []
  };
}

function reviewOut(id, data) {
  return {
    ...data,
    id,
    created_at: iso(data.created_at),
    updated_at: iso(data.updated_at)
  };
}

function bookingOut(id, data) {
  return {
    ...data,
    id,
    created_at: iso(data.created_at),
    tutors: { name: data.tutor_name || "Ustoz", subject: data.tutor_subject || "" }
  };
}

function adminLog(action, targetType, targetId, reason) {
  return {
    admin_id: needUser(),
    action,
    target_type: targetType || null,
    target_id: targetId || null,
    reason: reason || null,
    created_at: now()
  };
}

function parseReviewId(reviewId) {
  const s = String(reviewId || "");
  const i = s.indexOf("_");
  if (i <= 0) throw new Error("Sharh topilmadi");
  return { tutorId: s.slice(0, i), uid: s.slice(i + 1) };
}

async function commitDeletes(refs, extra) {
  const seen = new Map();
  refs.forEach((r) => seen.set(r.path, r));
  const list = Array.from(seen.values());
  let batch = fbDb.batch();
  let n = 0;
  for (const ref of list) {
    batch.delete(ref);
    n++;
    if (n >= 450) {
      await batch.commit();
      batch = fbDb.batch();
      n = 0;
    }
  }
  if (extra) {
    batch.set(extra.ref, extra.data);
    n++;
  }
  if (n > 0) await batch.commit();
}

function mapPendingDocs(docs) {
  return docs
    .map((d) => {
      const b = bookingOut(d.id, d.data());
      return b;
    })
    .sort(byNewest);
}

/* =========================================================
   DB — barcha ma'lumot almashinuvi shu yerda
   ========================================================= */
const DB = {
  ready: firebaseReady,
  client: firebaseReady
    ? {
        auth: {
          onAuthStateChange(cb) {
            let first = true;
            fbAuth.onAuthStateChanged((u) => {
              const event = first ? "INITIAL_SESSION" : (u ? "SIGNED_IN" : "SIGNED_OUT");
              first = false;
              cb(event, wrapSession(u));
            });
          }
        }
      }
    : null,

  /* ---------- AUTH ---------- */
  async signInWithGoogle() {
    if (!fbAuth) throw new Error("Firebase sozlanmagan (db.js)");
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      await fbAuth.signInWithPopup(provider);
    } catch (e) {
      if (e && (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment")) {
        await fbAuth.signInWithRedirect(provider);
        return;
      }
      throw dbError(e);
    }
  },

  async signOut() {
    if (!fbAuth) return;
    try {
      await fbAuth.signOut();
    } catch (e) {
      throw dbError(e);
    }
  },

  async getSession() {
    if (!fbAuth) return null;
    let u = fbAuth.currentUser;
    if (!u) {
      u = await new Promise((resolve) => {
        const un = fbAuth.onAuthStateChanged((user) => {
          un();
          resolve(user);
        });
      });
    }
    return wrapSession(u);
  },

  /* ---------- PROFIL ---------- */
  async fetchProfile(userId) {
    const ref = fbDb.collection("profiles").doc(userId);
    let snap;
    try {
      snap = await ref.get();
    } catch (e) {
      throw dbError(e);
    }
    if (snap.exists) return profileOut(snap.id, snap.data());

    const u = fbAuth.currentUser;
    if (!u || u.uid !== userId) throw new Error("Profil topilmadi");
    const created = {
      email: u.email || "",
      full_name: u.displayName || (u.email ? u.email.split("@")[0] : "Foydalanuvchi"),
      avatar_url: u.photoURL || "",
      role: null,
      onboarded: false,
      created_at: now(),
      updated_at: now()
    };
    try {
      await ref.set(created);
    } catch (e) {
      const again = await ref.get().catch(() => null);
      if (again && again.exists) return profileOut(again.id, again.data());
      throw dbError(e);
    }
    return profileOut(userId, { ...created, created_at: new Date(), updated_at: new Date() });
  },

  async updateProfile(userId, patch) {
    const uid = needUser();
    if (uid !== userId) throw new Error("Ruxsat yo'q");
    const allowed = ["full_name", "child_name", "child_grade"];
    const data = {};
    allowed.forEach((k) => {
      if (patch && Object.prototype.hasOwnProperty.call(patch, k)) data[k] = patch[k];
    });
    data.updated_at = now();
    const ref = fbDb.collection("profiles").doc(userId);
    try {
      await ref.update(data);
      const snap = await ref.get();
      return profileOut(snap.id, snap.data());
    } catch (e) {
      throw dbError(e);
    }
  },

  async setMyRole(role) {
    if (role !== "teacher" && role !== "student" && role !== "parent") {
      throw new Error("Noto'g'ri rol: faqat teacher, student yoki parent ruxsat etilgan");
    }
    const uid = needUser();
    const ref = fbDb.collection("profiles").doc(uid);
    try {
      return await fbDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new Error("Profil topilmadi");
        const d = snap.data();
        if (d.onboarded) throw new Error("Rol allaqachon tanlangan");
        tx.update(ref, { role, onboarded: true, updated_at: now() });
        return profileOut(uid, { ...d, role, onboarded: true, updated_at: new Date() });
      });
    } catch (e) {
      throw dbError(e);
    }
  },

  /* ---------- JAMOAT MA'LUMOTLARI ---------- */
  async fetchPublicTutors() {
    let snap;
    try {
      snap = await fbDb.collection("tutors").where("status", "==", "active").get();
    } catch (e) {
      throw dbError(e);
    }
    const list = snap.docs.map((d) => tutorOut(d.id, d.data())).sort(byNewest);
    const reviews = await Promise.all(
      list.map((t) =>
        fbDb
          .collection("tutors")
          .doc(t.id)
          .collection("public_reviews")
          .get()
          .then((rs) => rs.docs.map((r) => reviewOut(r.id, r.data())).sort(byNewest))
          .catch(() => [])
      )
    );
    list.forEach((t, i) => {
      t.reviews = reviews[i];
    });
    return list;
  },

  async addBooking(row) {
    let tutorSnap;
    try {
      tutorSnap = await fbDb.collection("tutors").doc(row.tutor_id).get();
    } catch (e) {
      throw dbError(e);
    }
    if (!tutorSnap.exists) throw new Error("Ustoz topilmadi");
    const tutor = tutorSnap.data();
    const newId = fbDb.collection("bookings").doc().id;
    const data = {
      tutor_id: row.tutor_id,
      tutor_name: tutor.name || "",
      tutor_subject: tutor.subject || "",
      student_id: row.student_id || null,
      name: row.name,
      phone: row.phone,
      note: row.note || null,
      created_at: now()
    };
    const batch = fbDb.batch();
    batch.set(fbDb.collection("tutors").doc(row.tutor_id).collection("bookings").doc(newId), data);
    if (row.student_id) {
      batch.set(fbDb.collection("profiles").doc(row.student_id).collection("bookings").doc(newId), data);
    }
    try {
      await batch.commit();
    } catch (e) {
      throw dbError(e);
    }
    return { id: newId };
  },

  async addReview(row) {
    const uid = needUser();
    if (row.user_id && row.user_id !== uid) throw new Error("Ruxsat yo'q");
    const tutorRef = fbDb.collection("tutors").doc(row.tutor_id);
    const revRef = tutorRef.collection("reviews").doc(uid);
    const duplicate = () => {
      const err = new Error("Siz bu ustozga allaqachon sharh yozgansiz.");
      err.code = "23505";
      return err;
    };

    let tutorSnap;
    try {
      tutorSnap = await tutorRef.get();
    } catch (e) {
      throw dbError(e);
    }
    if (!tutorSnap.exists) throw new Error("Ustoz topilmadi");
    const tutor = tutorSnap.data();
    if (tutor.status !== "active") throw new Error("Bu ustoz hozir katalogda emas.");
    if (tutor.owner_id === uid) throw new Error("O'z e'loningizga sharh yoza olmaysiz.");

    const existing = await revRef.get().catch(() => null);
    if (existing && existing.exists) throw duplicate();

    const data = {
      tutor_id: row.tutor_id,
      user_id: uid,
      author: row.author,
      rating: row.rating,
      text: row.text,
      status: "pending",
      created_at: now()
    };
    const batch = fbDb.batch();
    batch.set(revRef, data);
    batch.set(fbDb.collection("profiles").doc(uid).collection("my_reviews").doc(row.tutor_id), {
      ...data,
      tutor_name: tutor.name || "",
      tutor_subject: tutor.subject || ""
    });
    try {
      await batch.commit();
    } catch (e) {
      if (e && (e.code === "permission-denied" || e.code === "already-exists")) throw duplicate();
      throw dbError(e);
    }
    return { id: row.tutor_id + "_" + uid, status: "pending", created_at: new Date() };
  },

  /* ---------- O'QUVCHI / OTA-ONA ---------- */
  async fetchMyBookings(userId) {
    let snap;
    try {
      snap = await fbDb.collection("profiles").doc(userId).collection("bookings").get();
    } catch (e) {
      throw dbError(e);
    }
    return mapPendingDocs(snap.docs);
  },

  async fetchMyReviews(userId) {
    let snap;
    try {
      snap = await fbDb.collection("profiles").doc(userId).collection("my_reviews").get();
    } catch (e) {
      throw dbError(e);
    }
    return snap.docs
      .map((d) => {
        const x = reviewOut(d.id, d.data());
        return {
          ...x,
          tutors: { name: x.tutor_name || "Ustoz", subject: x.tutor_subject || "" }
        };
      })
      .sort(byNewest);
  },

  async fetchFavorites(userId) {
    const uid = needUser();
    if (uid !== userId) throw new Error("Ruxsat yo'q");
    let snap;
    try {
      snap = await fbDb.collection("favorites").where("user_id", "==", userId).get();
    } catch (e) {
      throw dbError(e);
    }
    const rows = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        let tutors = null;
        try {
          const ts = await fbDb.collection("tutors").doc(data.tutor_id).get();
          if (ts.exists) tutors = tutorOut(ts.id, ts.data());
        } catch (e) {
          tutors = null;
        }
        return {
          id: d.id,
          tutor_id: data.tutor_id,
          created_at: iso(data.created_at),
          tutors
        };
      })
    );
    return rows.sort(byNewest);
  },

  async addFavorite(userId, tutorId) {
    const uid = needUser();
    if (uid !== userId) throw new Error("Ruxsat yo'q");
    try {
      await fbDb.collection("favorites").doc(uid + "_" + tutorId).set({
        user_id: uid,
        tutor_id: tutorId,
        created_at: now()
      });
    } catch (e) {
      if (e && (e.code === "permission-denied" || e.code === "already-exists")) return true;
      throw dbError(e);
    }
    return true;
  },

  async removeFavorite(userId, tutorId) {
    const uid = needUser();
    if (uid !== userId) throw new Error("Ruxsat yo'q");
    try {
      await fbDb.collection("favorites").doc(uid + "_" + tutorId).delete();
    } catch (e) {
      throw dbError(e);
    }
    return true;
  },

  /* ---------- USTOZ PANELI ---------- */
  async fetchMyTutor(userId) {
    let snap;
    try {
      snap = await fbDb.collection("tutors").where("owner_id", "==", userId).get();
    } catch (e) {
      throw dbError(e);
    }
    if (snap.empty) return null;
    const docs = snap.docs.slice().sort((a, b) => {
      const at = a.data().created_at;
      const bt = b.data().created_at;
      const am = at && at.toMillis ? at.toMillis() : 0;
      const bm = bt && bt.toMillis ? bt.toMillis() : 0;
      return bm - am;
    });
    const d = docs[0];
    const tutor = tutorOut(d.id, d.data());
    const base = fbDb.collection("tutors").doc(d.id);
    const [rs, bs] = await Promise.all([base.collection("reviews").get(), base.collection("bookings").get()]);
    tutor.reviews = rs.docs.map((r) => reviewOut(r.id, r.data())).sort(byNewest);
    tutor.bookings = bs.docs.map((b) => bookingOut(b.id, b.data())).sort(byNewest);
    return tutor;
  },

  async createTutor(payload, phone, userId) {
    const uid = needUser();
    if (uid !== userId) throw new Error("Ruxsat yo'q");
    const data = {
      owner_id: uid,
      name: payload.name,
      subject: payload.subject,
      price: payload.price,
      exp: payload.exp,
      district: payload.district,
      address: payload.address || "",
      format: payload.format,
      cert: payload.cert || "",
      bio: payload.bio || "",
      phone: phone || "",
      verified: false,
      status: "active",
      removed_reason: null,
      removed_at: null,
      created_at: now(),
      updated_at: now()
    };
    try {
      const ref = await fbDb.collection("tutors").add(data);
      return tutorOut(ref.id, { ...data, created_at: new Date(), updated_at: new Date() });
    } catch (e) {
      throw dbError(e);
    }
  },

  async updateTutor(tutorId, payload, phone) {
    needUser();
    const patch = {
      name: payload.name,
      subject: payload.subject,
      price: payload.price,
      exp: payload.exp,
      district: payload.district,
      address: payload.address || "",
      format: payload.format,
      cert: payload.cert || "",
      bio: payload.bio || "",
      updated_at: now()
    };
    if (phone !== undefined) patch.phone = phone || "";
    const ref = fbDb.collection("tutors").doc(tutorId);
    try {
      await ref.update(patch);
      const snap = await ref.get();
      return tutorOut(snap.id, snap.data());
    } catch (e) {
      throw dbError(e);
    }
  },

  async setMyTutorStatus(tutorId, status) {
    if (status !== "active" && status !== "hidden") {
      throw new Error("Noto'g'ri holat: faqat active yoki hidden");
    }
    needUser();
    try {
      await fbDb.collection("tutors").doc(tutorId).update({ status, updated_at: now() });
    } catch (e) {
      throw dbError(e);
    }
    return true;
  },

  /* ---------- ADMIN PANELI ---------- */
  async adminTutors() {
    let snap;
    try {
      snap = await fbDb.collection("tutors").get();
    } catch (e) {
      throw dbError(e);
    }
    return snap.docs.map((d) => tutorOut(d.id, d.data())).sort(byNewest);
  },

  async adminProfiles() {
    let snap;
    try {
      snap = await fbDb.collection("profiles").get();
    } catch (e) {
      throw dbError(e);
    }
    return snap.docs.map((d) => profileOut(d.id, d.data())).sort(byNewest);
  },

  async adminBookingsCount() {
    let snap;
    try {
      snap = await fbDb.collection("tutors").get();
    } catch (e) {
      throw dbError(e);
    }
    let count = 0;
    await Promise.all(
      snap.docs.map(async (d) => {
        const bs = await fbDb.collection("tutors").doc(d.id).collection("bookings").get();
        count += bs.size;
      })
    );
    return count;
  },

  async adminPendingReviews() {
    let tSnap;
    try {
      tSnap = await fbDb.collection("tutors").get();
    } catch (e) {
      throw dbError(e);
    }
    const chunks = await Promise.all(
      tSnap.docs.map(async (d) => {
        const rs = await fbDb
          .collection("tutors")
          .doc(d.id)
          .collection("reviews")
          .where("status", "==", "pending")
          .get();
        return rs.docs.map((r) => ({
          ...reviewOut(r.id, r.data()),
          id: d.id + "_" + r.id,
          tutors: { name: d.data().name || "Ustoz" }
        }));
      })
    );
    const rows = [];
    chunks.forEach((c) => c.forEach((r) => rows.push(r)));
    return rows.sort(byNewest);
  },

  async adminActions() {
    let snap;
    try {
      snap = await fbDb.collection("admin_actions").get();
    } catch (e) {
      throw dbError(e);
    }
    return snap.docs
      .map((d) => ({ ...d.data(), id: d.id, created_at: iso(d.data().created_at) }))
      .sort(byNewest)
      .slice(0, 25);
  },

  async adminSetTutorStatus(tutorId, status, reason) {
    if (status !== "active" && status !== "hidden" && status !== "removed") {
      throw new Error("Noto'g'ri holat");
    }
    const ref = fbDb.collection("tutors").doc(tutorId);
    try {
      const snap = await ref.get();
      if (!snap.exists) throw new Error("Ustoz topilmadi");
      const batch = fbDb.batch();
      batch.update(ref, {
        status,
        removed_reason: status === "removed" ? (reason && reason.trim() ? reason.trim() : null) : null,
        removed_at: status === "removed" ? now() : null,
        updated_at: now()
      });
      batch.set(fbDb.collection("admin_actions").doc(), adminLog("set_tutor_status:" + status, "tutor", tutorId, reason));
      await batch.commit();
    } catch (e) {
      throw dbError(e);
    }
    return true;
  },

  async adminDeleteTutor(tutorId) {
    needUser();
    const tutorRef = fbDb.collection("tutors").doc(tutorId);
    try {
      const snap = await tutorRef.get();
      if (!snap.exists) throw new Error("Ustoz topilmadi");
      const tname = snap.data().name || "";
      const base = fbDb.collection("tutors").doc(tutorId);
      const [revSnap, pubSnap, bookSnap, favSnap, profSnap] = await Promise.all([
        base.collection("reviews").get(),
        base.collection("public_reviews").get(),
        base.collection("bookings").get(),
        fbDb.collection("favorites").where("tutor_id", "==", tutorId).get(),
        fbDb.collection("profiles").get()
      ]);
      const refs = [tutorRef];
      const seenUsers = new Set();
      revSnap.docs.forEach((d) => {
        refs.push(base.collection("reviews").doc(d.id));
        seenUsers.add(d.id);
      });
      pubSnap.docs.forEach((d) => {
        refs.push(base.collection("public_reviews").doc(d.id));
        seenUsers.add(d.id);
      });
      bookSnap.docs.forEach((d) => {
        refs.push(base.collection("bookings").doc(d.id));
        const sid = d.data().student_id;
        if (sid) refs.push(fbDb.collection("profiles").doc(sid).collection("bookings").doc(d.id));
      });
      favSnap.docs.forEach((d) => refs.push(d.ref));
      seenUsers.forEach((uid) => {
        refs.push(fbDb.collection("profiles").doc(uid).collection("my_reviews").doc(tutorId));
      });
      profSnap.docs.forEach((d) => {
        refs.push(fbDb.collection("profiles").doc(d.id).collection("my_reviews").doc(tutorId));
      });
      await commitDeletes(refs, {
        ref: fbDb.collection("admin_actions").doc(),
        data: adminLog("delete_tutor", "tutor", tutorId, tname)
      });
    } catch (e) {
      throw dbError(e);
    }
    return true;
  },

  async adminSetReviewStatus(reviewId, status) {
    if (status !== "pending" && status !== "approved" && status !== "rejected") {
      throw new Error("Noto'g'ri holat");
    }
    needUser();
    const { tutorId, uid } = parseReviewId(reviewId);
    const base = fbDb.collection("tutors").doc(tutorId);
    const revRef = base.collection("reviews").doc(uid);
    try {
      const snap = await revRef.get();
      if (!snap.exists) throw new Error("Sharh topilmadi");
      const data = snap.data();
      const batch = fbDb.batch();
      batch.update(revRef, { status, updated_at: now() });
      const pubRef = base.collection("public_reviews").doc(uid);
      if (status === "approved") {
        batch.set(pubRef, {
          tutor_id: data.tutor_id,
          user_id: data.user_id || uid,
          author: data.author,
          rating: data.rating,
          text: data.text,
          status: "approved",
          created_at: data.created_at || now(),
          updated_at: now()
        });
      } else {
        batch.delete(pubRef);
      }
      batch.set(
        fbDb.collection("profiles").doc(uid).collection("my_reviews").doc(tutorId),
        { status, updated_at: now() },
        { merge: true }
      );
      batch.set(fbDb.collection("admin_actions").doc(), adminLog("set_review_status:" + status, "review", reviewId, null));
      await batch.commit();
    } catch (e) {
      throw dbError(e);
    }
    return { id: reviewId, status };
  },

  async adminDeleteReview(reviewId) {
    needUser();
    const { tutorId, uid } = parseReviewId(reviewId);
    const base = fbDb.collection("tutors").doc(tutorId);
    try {
      const snap = await base.collection("reviews").doc(uid).get();
      if (!snap.exists) throw new Error("Sharh topilmadi");
      const batch = fbDb.batch();
      batch.delete(base.collection("reviews").doc(uid));
      batch.delete(base.collection("public_reviews").doc(uid));
      batch.delete(fbDb.collection("profiles").doc(uid).collection("my_reviews").doc(tutorId));
      batch.set(fbDb.collection("admin_actions").doc(), adminLog("delete_review", "review", reviewId, null));
      await batch.commit();
    } catch (e) {
      throw dbError(e);
    }
    return true;
  },

  async adminSetVerified(tutorId, value) {
    needUser();
    const ref = fbDb.collection("tutors").doc(tutorId);
    try {
      const snap = await ref.get();
      if (!snap.exists) throw new Error("Ustoz topilmadi");
      const batch = fbDb.batch();
      batch.update(ref, { verified: !!value, updated_at: now() });
      batch.set(fbDb.collection("admin_actions").doc(), adminLog("set_verified:" + (!!value), "tutor", tutorId, null));
      await batch.commit();
    } catch (e) {
      throw dbError(e);
    }
    return true;
  }
};
