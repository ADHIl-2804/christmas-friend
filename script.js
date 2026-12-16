// ==========================================
// 1. FIREBASE CONFIG
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyC_3HSfv8Lf5i9hQSmA7_fCS7Yol6u_L2s",
  authDomain: "christmas-friend-5fcf7.firebaseapp.com",
  projectId: "christmas-friend-5fcf7",
  storageBucket: "christmas-friend-5fcf7.firebasestorage.app",
  messagingSenderId: "414174872038",
  appId: "1:414174872038:web:babde72285ae41142d9627",
  measurementId: "G-SJNJJP94ZV"
};

const ADMIN_PIN = "Chr";

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const studentsRef = db.collection("students");

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

document.addEventListener("DOMContentLoaded", () => {
  const page = document.body.dataset.page;
  if (page === "student") initStudentPage();
  if (page === "admin") initAdminPage();
});

// ==========================================
// 2. STUDENT PAGE LOGIC (LIVE RANDOM DRAW)
// ==========================================
function initStudentPage() {
  const select = document.getElementById("studentSelect");
  const drawBtn = document.getElementById("drawBtn");
  const drawSection = document.getElementById("drawSection");
  const resultSection = document.getElementById("resultSection");
  const studentNameDisplay = document.getElementById("studentNameDisplay");
  const friendNameDisplay = document.getElementById("friendNameDisplay");
  const statusMessage = document.getElementById("statusMessage");

  let studentsData = [];

  studentsRef.orderBy("name").onSnapshot((snapshot) => {
    studentsData = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    if (studentsData.length < 2) {
      select.innerHTML = `<option value="">Waiting for Admin to add students...</option>`;
      statusMessage.textContent = "⏳ Waiting for Admin to add at least 2 students.";
      statusMessage.classList.remove("hidden");
      drawBtn.disabled = true;
      return;
    }

    statusMessage.classList.add("hidden");

    const previousSelection = select.value;
    select.innerHTML = `<option value="">-- Select Your Name --</option>`;

    studentsData.forEach((student) => {
      const option = document.createElement("option");
      option.value = student.id;
      if (student.hasDrawn) {
        option.textContent = `${student.name} (Already Picked ✅)`;
        option.disabled = true;
      } else {
        option.textContent = student.name;
      }
      select.appendChild(option);
    });

    if (previousSelection) select.value = previousSelection;
    drawBtn.disabled = !select.value;
  });

  select.addEventListener("change", () => {
    drawBtn.disabled = !select.value;
  });

  drawBtn.addEventListener("click", async () => {
    const selectedId = select.value;
    const student = studentsData.find((s) => s.id === selectedId);
    if (!student) return;

    const confirmed = confirm(
      `Are you sure you are "${student.name}"?\n\nYou only get ONE chance to pick your Christmas friend!`
    );
    if (!confirmed) return;

    drawBtn.disabled = true;
    drawBtn.textContent = "Picking your friend...";

    try {
      // Retry up to 3 times if two students click at the exact same millisecond
      let assignedFriend = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        const snapshot = await studentsRef.get();
        const allStudents = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

        const picker = allStudents.find((s) => s.id === selectedId);
        if (!picker) throw new Error("Student not found.");
        if (picker.hasDrawn) throw new Error("You have already picked your Christmas friend!");

        const unpicked = allStudents.filter((s) => !s.hasDrawn);
        const availableTargets = allStudents.filter((s) => !s.isTaken);

        // Deadlock prevention: if only 2 students are left to pick,
        // and the other student hasn't been taken yet, force picking them
        // so the last student doesn't get stuck with their own name.
        let chosenTarget = null;
        if (unpicked.length === 2) {
          const otherStudent = unpicked.find((s) => s.id !== picker.id);
          if (otherStudent && availableTargets.some((t) => t.id === otherStudent.id)) {
            chosenTarget = otherStudent;
          }
        }

        if (!chosenTarget) {
          const validTargets = availableTargets.filter((t) => t.id !== picker.id);
          if (validTargets.length === 0) {
            throw new Error("No available friends left to pick. Ask the Admin to check the list.");
          }
          chosenTarget = validTargets[Math.floor(Math.random() * validTargets.length)];
        }

        try {
          const pickerRef = studentsRef.doc(picker.id);
          const targetRef = studentsRef.doc(chosenTarget.id);

          assignedFriend = await db.runTransaction(async (transaction) => {
            const pDoc = await transaction.get(pickerRef);
            const tDoc = await transaction.get(targetRef);

            if (pDoc.data().hasDrawn) {
              throw new Error("ALREADY_DRAWN");
            }
            if (tDoc.data().isTaken) {
              throw new Error("TARGET_TAKEN");
            }

            transaction.update(pickerRef, {
              friend: tDoc.data().name,
              friendId: tDoc.id,
              hasDrawn: true,
              drawnAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            transaction.update(targetRef, {
              isTaken: true
            });

            return tDoc.data().name;
          });

          break; // Success! Exit retry loop
        } catch (txErr) {
          if (txErr.message === "ALREADY_DRAWN") {
            throw new Error("You have already picked your Christmas friend!");
          }
          if (txErr.message !== "TARGET_TAKEN" || attempt === 2) {
            throw new Error("Someone else picked at the exact same moment. Please tap the button again.");
          }
        }
      }

      // Reveal the friend
      studentNameDisplay.textContent = student.name;
      friendNameDisplay.textContent = assignedFriend;
      drawSection.classList.add("hidden");
      resultSection.classList.remove("hidden");
    } catch (err) {
      alert(err.message);
      drawBtn.textContent = "🎁 Reveal My Christmas Friend";
      drawBtn.disabled = false;
    }
  });
}

// ==========================================
// 3. ADMIN PAGE LOGIC
// ==========================================
function initAdminPage() {
  const loginSection = document.getElementById("loginSection");
  const dashboardSection = document.getElementById("dashboardSection");
  const pinInput = document.getElementById("adminPinInput");
  const loginBtn = document.getElementById("loginBtn");
  const loginError = document.getElementById("loginError");

  const namesInput = document.getElementById("namesInput");
  const addStudentsBtn = document.getElementById("addStudentsBtn");
  const generatePairsBtn = document.getElementById("generatePairsBtn");
  const clearAllBtn = document.getElementById("clearAllBtn");
  const togglePrivacyBtn = document.getElementById("togglePrivacyBtn");

  const totalCount = document.getElementById("totalCount");
  const drawnCount = document.getElementById("drawnCount");
  const lotStatus = document.getElementById("lotStatus");
  const tableBody = document.getElementById("tableBody");

  // Hide the old Shuffle button automatically if it's still in admin.html
  if (generatePairsBtn) generatePairsBtn.classList.add("hidden");

  let studentsList = [];
  let hideFriends = false;

  function attemptLogin() {
    if (pinInput.value.trim() === ADMIN_PIN) {
      loginSection.classList.add("hidden");
      dashboardSection.classList.remove("hidden");
      loadAdminData();
    } else {
      loginError.classList.remove("hidden");
    }
  }

  loginBtn.addEventListener("click", attemptLogin);
  pinInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") attemptLogin();
  });

  function loadAdminData() {
    studentsRef.orderBy("name").onSnapshot((snapshot) => {
      studentsList = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      renderAdminTable();
    });
  }

  function renderAdminTable() {
    totalCount.textContent = studentsList.length;
    const picked = studentsList.filter((s) => s.hasDrawn).length;
    drawnCount.textContent = `${picked} / ${studentsList.length}`;
    lotStatus.textContent = studentsList.length >= 2 ? "Live ✅" : "Add Students";

    if (studentsList.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="5" class="center-text">No students added yet.</td></tr>`;
      return;
    }

    tableBody.innerHTML = studentsList
      .map((s, index) => {
        const friendText = s.friend ? escapeHtml(s.friend) : "<em>Waiting to pick...</em>";
        const blurClass = hideFriends && s.friend ? "blurred" : "";
        const statusBadge = s.hasDrawn
          ? `<span class="status-pill status-picked">Picked ✅</span>`
          : `<span class="status-pill status-pending">Pending</span>`;

        return `
          <tr>
            <td>${index + 1}</td>
            <td><strong>${escapeHtml(s.name)}</strong></td>
            <td class="${blurClass}">${friendText}</td>
            <td>${statusBadge}</td>
            <td>
              ${s.hasDrawn ? `<button class="btn btn-secondary btn-sm" onclick="resetStudentPick('${s.id}')">Reset Pick</button>` : ""}
              <button class="btn btn-danger btn-sm" onclick="deleteStudent('${s.id}')">Delete</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  addStudentsBtn.addEventListener("click", async () => {
    const raw = namesInput.value.trim();
    if (!raw) return alert("Please enter at least one student name.");

    const existingNames = new Set(studentsList.map((s) => s.name.toLowerCase()));
    const newNames = raw
      .split(/[\n,]+/)
      .map((n) => n.trim())
      .filter((n) => n.length > 0 && !existingNames.has(n.toLowerCase()));

    const uniqueNewNames = [...new Map(newNames.map((n) => [n.toLowerCase(), n])).values()];

    if (uniqueNewNames.length === 0) {
      return alert("All entered names are already in the list.");
    }

    const batch = db.batch();
    uniqueNewNames.forEach((name) => {
      const ref = studentsRef.doc();
      batch.set(ref, {
        name: name,
        friend: "",
        friendId: "",
        hasDrawn: false,
        isTaken: false
      });
    });

    await batch.commit();
    namesInput.value = "";
    alert(`Added ${uniqueNewNames.length} student(s). They can now open the student page and pick live!`);
  });

  clearAllBtn.addEventListener("click", async () => {
    if (studentsList.length === 0) return;
    if (!confirm("Delete ALL students and reset the entire lot?")) return;

    const batch = db.batch();
    studentsList.forEach((s) => batch.delete(studentsRef.doc(s.id)));
    await batch.commit();
  });

  togglePrivacyBtn.addEventListener("click", () => {
    hideFriends = !hideFriends;
    togglePrivacyBtn.textContent = hideFriends ? "👁️ Show Friend Names" : "🙈 Hide Friend Names";
    renderAdminTable();
  });

  window.deleteStudent = async (id) => {
    if (!confirm("Remove this student?")) return;
    await studentsRef.doc(id).delete();
  };

  // Resets a student's pick AND frees up the friend they had picked
  window.resetStudentPick = async (id) => {
    if (!confirm("Reset this student's pick so they can draw again?")) return;
    const student = studentsList.find((s) => s.id === id);
    const batch = db.batch();

    batch.update(studentsRef.doc(id), {
      friend: "",
      friendId: "",
      hasDrawn: false
    });

    if (student && student.friendId) {
      batch.update(studentsRef.doc(student.friendId), {
        isTaken: false
      });
    }

    await batch.commit();
  };
}