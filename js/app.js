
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

const createFolderBtn = document.getElementById("createFolderBtn");
const breadcrumbs = document.getElementById("breadcrumbs");
const folderTitle = document.getElementById("folderTitle");

let currentUser = null;
let currentFolder = [];

// Chemin du dossier actuel
function getCurrentPath() {
  return [currentUser.id, ...currentFolder].join("/");
}

// Affichage de l'espace connecté
function showCloud(user) {
  currentUser = user;
  currentFolder = [];

  loginSection.classList.add("hidden");
  cloudSection.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");

  loadFiles();
}

// Affichage de la connexion
function showLogin() {
  currentUser = null;
  currentFolder = [];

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

// Navigation entre dossiers
function updateBreadcrumbs() {
  breadcrumbs.replaceChildren();

  const rootBtn = document.createElement("button");
  rootBtn.textContent = "Mes fichiers";

  rootBtn.addEventListener("click", () => {
    currentFolder = [];
    loadFiles();
  });

  breadcrumbs.appendChild(rootBtn);

  currentFolder.forEach((folder, index) => {
    const separator = document.createElement("span");
    separator.textContent = "/";
    breadcrumbs.appendChild(separator);

    const btn = document.createElement("button");
    btn.textContent = folder;

    btn.addEventListener("click", () => {
      currentFolder = currentFolder.slice(0, index + 1);
      loadFiles();
    });

    breadcrumbs.appendChild(btn);
  });

  folderTitle.textContent = currentFolder.length
    ? currentFolder[currentFolder.length - 1]
    : "Mes fichiers";
}

// Créer un dossier
createFolderBtn.addEventListener("click", createFolder);

async function createFolder() {
  const name = prompt("Nom du nouveau dossier :");

  if (!name) return;

  const folderName = name.trim();

  if (
    !folderName ||
    folderName === "." ||
    folderName === ".." ||
    /[\/\\]/.test(folderName) ||
    /[\u0000-\u001F\u007F]/.test(folderName)
  ) {
    alert("Nom de dossier invalide.");
    return;
  }

  createFolderBtn.disabled = true;

  const path = `${getCurrentPath()}/${folderName}/.keep`;

  const { error } = await client.storage
    .from(BUCKET)
    .upload(
      path,
      new Blob([""], { type: "text/plain" }),
      { contentType: "text/plain", upsert: false }
    );

  createFolderBtn.disabled = false;

  if (error) {
    alert("Impossible de créer le dossier : " + error.message);
    return;
  }

  await loadFiles();
}

// Sélection des fichiers
selectBtn.addEventListener("click", () => {
  fileInput.click();
});

// Envoyer des fichiers dans le dossier actuel
fileInput.addEventListener("change", async () => {
  const files = Array.from(fileInput.files);

  if (!files.length || !currentUser) return;

  selectBtn.disabled = true;

  for (const file of files) {
    uploadMessage.textContent = "Envoi de " + file.name + "...";

    const safeName = file.name.replace(/[\\/]/g, "_");

    const path =
      `${getCurrentPath()}/${crypto.randomUUID()}-${safeName}`;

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

// Ouvrir un dossier
function openFolder(name) {
  currentFolder.push(name);
  loadFiles();
}

// Charger les fichiers et dossiers
async function loadFiles() {
  if (!currentUser) return;

  fileList.textContent = "Chargement...";
  updateBreadcrumbs();

  const { data, error } = await client.storage
    .from(BUCKET)
    .list(getCurrentPath(), {
      limit: 100,
      sortBy: { column: "name", order: "asc" }
    });

  if (error) {
    fileList.textContent = "Erreur : " + error.message;
    return;
  }

  fileList.replaceChildren();

  if (!data || data.length === 0) {
    fileList.textContent = "Ce dossier est vide.";
    return;
  }

  // Afficher les dossiers
  const folders = data.filter(item => item.id === null);

  folders.forEach(folder => {
    const item = document.createElement("div");
    item.className = "file-item folder-item";

    const icon = document.createElement("div");
    icon.className = "folder-icon";
    icon.textContent = "📁";

    const info = document.createElement("div");
    info.className = "file-info";

    const name = document.createElement("div");
    name.className = "file-name";
    name.textContent = folder.name;

    const description = document.createElement("div");
    description.className = "file-size";
    description.textContent = "Dossier";

    info.append(name, description);
    item.append(icon, info);

    item.addEventListener("click", () => {
      openFolder(folder.name);
    });

    fileList.appendChild(item);
  });

  // Afficher les fichiers
  const files = data.filter(item => item.id !== null);

  files
    .filter(file => file.name !== ".keep")
    .forEach(file => {
      const path = `${getCurrentPath()}/${file.name}`;

      const item = document.createElement("div");
      item.className = "file-item";

      const icon = document.createElement("div");
      icon.textContent = "📄";

      const info = document.createElement("div");
      info.className = "file-info";

      const name = document.createElement("div");
      name.className = "file-name";
      name.textContent = file.name.replace(
        /^[0-9a-f-]{36}-/i,
        ""
      );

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
    });

  if (!fileList.children.length) {
    fileList.textContent = "Ce dossier est vide.";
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

  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  }
});

init();
