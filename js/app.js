
const BUCKET = "fichiers";

const loginSection = document.getElementById("loginSection");
const cloudSection = document.getElementById("cloudSection");
const logoutBtn = document.getElementById("logoutBtn");

const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");

const fileInput = document.getElementById("fileInput");
const selectBtn = document.getElementById("selectBtn");
const uploadMessage = document.getElementById("uploadMessage");
const fileList = document.getElementById("fileList");
const refreshBtn = document.getElementById("refreshBtn");

let currentUser = null;

// Affichage de l'espace connecté
function showCloud(user) {
  currentUser = user;
  loginSection.classList.add("hidden");
  cloudSection.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");
  loadFiles();
}

// Affichage de la connexion
function showLogin() {
  currentUser = null;
  loginSection.classList.remove("hidden");
  cloudSection.classList.add("hidden");
  logoutBtn.classList.add("hidden");
}

// Vérification de la session
async function init() {
  const { data, error } = await client.auth.getSession();

  if (error) {
    loginMessage.textContent = error.message;
    return;
  }

  if (data.session) {
    showCloud(data.session.user);
  } else {
    showLogin();
  }
}

// Connexion
loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  loginMessage.textContent = "Connexion en cours...";

  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  const { data, error } = await client.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    loginMessage.textContent = "Erreur : " + error.message;
    return;
  }

  loginMessage.textContent = "";
  showCloud(data.user);
});

// Déconnexion
logoutBtn.addEventListener("click", async () => {
  const { error } = await client.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  showLogin();
});

// Sélection des fichiers
selectBtn.addEventListener("click", () => {
  fileInput.click();
});

fileInput.addEventListener("change", async () => {
  const files = Array.from(fileInput.files);

  if (!files.length) return;

  selectBtn.disabled = true;

  for (const file of files) {
    uploadMessage.textContent = "Envoi de " + file.name + "...";

    const safeName = file.name.replace(/[\\/]/g, "_");
    const path = `${currentUser.id}/${crypto.randomUUID()}-${safeName}`;

    const { error } = await client.storage
      .from(BUCKET)
      .upload(path, file);

    if (error) {
      uploadMessage.textContent =
        "Erreur pour " + file.name + " : " + error.message;
      selectBtn.disabled = false;
      fileInput.value = "";
      return;
    }
  }

  uploadMessage.textContent = "Tous les fichiers ont été envoyés !";

  fileInput.value = "";
  selectBtn.disabled = false;

  await loadFiles();
});

// Taille lisible
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " o";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " Ko";
  if (bytes < 1024 * 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(1) + " Mo";
  }

  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " Go";
}

// Charger les fichiers
async function loadFiles() {
  if (!currentUser) return;

  fileList.textContent = "Chargement...";

  const { data, error } = await client.storage
    .from(BUCKET)
    .list(currentUser.id, {
      limit: 100,
      sortBy: { column: "created_at", order: "desc" }
    });

  if (error) {
    fileList.textContent = "Erreur : " + error.message;
    return;
  }

  const files = (data || []).filter(file => file.id !== null);

  fileList.replaceChildren();

  if (files.length === 0) {
    fileList.textContent = "Aucun fichier pour le moment.";
    return;
  }

  for (const file of files) {
    const path = `${currentUser.id}/${file.name}`;

    const item = document.createElement("div");
    item.className = "file-item";

    const icon = document.createElement("div");
    icon.textContent = "📄";

    const info = document.createElement("div");
    info.className = "file-info";

    const name = document.createElement("div");
    name.className = "file-name";
    name.textContent = file.name.replace(/^[0-9a-f-]{36}-/i, "");

    const size = document.createElement("div");
    size.className = "file-size";
    size.textContent = formatSize(file.metadata?.size || 0);

    info.append(name, size);

    const actions = document.createElement("div");
    actions.className = "file-actions";

    const downloadBtn = document.createElement("button");
    downloadBtn.textContent = "Télécharger";

    downloadBtn.addEventListener("click", () => {
      downloadFile(path, name.textContent);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Supprimer";
    deleteBtn.className = "delete-btn";

    deleteBtn.addEventListener("click", () => {
      deleteFile(path);
    });

    actions.append(downloadBtn, deleteBtn);
    item.append(icon, info, actions);
    fileList.appendChild(item);
  }
}

// Télécharger un fichier
async function downloadFile(path, filename) {
  const { data, error } = await client.storage
    .from(BUCKET)
    .download(path);

  if (error) {
    alert("Erreur de téléchargement : " + error.message);
    return;
  }

  const url = URL.createObjectURL(data);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}

// Supprimer un fichier
async function deleteFile(path) {
  if (!confirm("Veux-tu vraiment supprimer ce fichier ?")) return;

  const { error } = await client.storage
    .from(BUCKET)
    .remove([path]);

  if (error) {
    alert("Erreur : " + error.message);
    return;
  }

  await loadFiles();
}

// Actualiser la liste
refreshBtn.addEventListener("click", loadFiles);

// Suivre les changements de connexion
client.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    showLogin();
  } else if (event === "SIGNED_IN" && session) {
    showCloud(session.user);
  }
});

init();
