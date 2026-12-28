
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
let busy = false;

function getCurrentPath() {
  return [currentUser.id, ...currentFolder].join("/");
}

function showCloud(user) {
  currentUser = user;
  currentFolder = [];

  loginSection.classList.add("hidden");
  cloudSection.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");

  loadFiles();
}

function showLogin() {
  currentUser = null;
  currentFolder = [];

  loginSection.classList.remove("hidden");
  cloudSection.classList.add("hidden");
  logoutBtn.classList.add("hidden");
}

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

// CONNEXION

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

logoutBtn.addEventListener("click", async () => {
  const { error } = await client.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  showLogin();
});

// NAVIGATION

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

function openFolder(name) {
  currentFolder.push(name);
  loadFiles();
}

// VALIDATION DES NOMS

function validFolderName(name) {
  return (
    name.length > 0 &&
    name !== "." &&
    name !== ".." &&
    !/[\/\\]/.test(name) &&
    !/[. ]$/.test(name) &&
    !/[<>:"|?*\u0000-\u001F]/.test(name) &&
    name.toLowerCase() !== ".keep"
  );
}

// LISTAGE PAGINÉ

async function listAll(path) {
  let results = [];
  let offset = 0;

  while (true) {
    const { data, error } = await client.storage
      .from(BUCKET)
      .list(path, {
        limit: 1000,
        offset,
        sortBy: { column: "name", order: "asc" }
      });

    if (error) throw error;

    results = results.concat(data || []);

    if (!data || data.length < 1000) break;

    offset += 1000;
  }

  return results;
}

// CRÉATION DE DOSSIER

createFolderBtn.addEventListener("click", async () => {
  const name = prompt("Nom du nouveau dossier :");

  if (name === null) return;

  const folderName = name.trim();

  if (!validFolderName(folderName)) {
    alert("Nom de dossier invalide.");
    return;
  }

  const path = `${getCurrentPath()}/${folderName}/.keep`;

  createFolderBtn.disabled = true;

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
});

// RÉCUPÉRER TOUS LES DOSSIERS

async function getAllFolders(path = currentUser.id, result = []) {
  const items = await listAll(path);

  for (const item of items) {
    if (item.id === null) {
      const folderPath = `${path}/${item.name}`;

      result.push(folderPath);

      await getAllFolders(folderPath, result);
    }
  }

  return result;
}

// RENOMMER UN DOSSIER

async function renameFolder(oldName) {
  const newName = prompt("Nouveau nom du dossier :", oldName);

  if (newName === null) return;

  const name = newName.trim();

  if (!validFolderName(name)) {
    alert("Nom de dossier invalide.");
    return;
  }

  if (name === oldName) return;

  const parentPath = getCurrentPath();
  const oldPath = `${parentPath}/${oldName}`;
  const newPath = `${parentPath}/${name}`;

  const siblings = await listAll(parentPath);

  if (siblings.some(item => item.name === name)) {
    alert("Un dossier portant ce nom existe déjà.");
    return;
  }

  const files = [];

  async function collectFiles(path) {
    const items = await listAll(path);

    for (const item of items) {
      const itemPath = `${path}/${item.name}`;

      if (item.id === null) {
        await collectFiles(itemPath);
      } else {
        files.push(itemPath);
      }
    }
  }

  try {
    await collectFiles(oldPath);

    const copied = [];

    for (const oldFile of files) {
      const newFile = newPath + oldFile.slice(oldPath.length);

      const { error } = await client.storage
        .from(BUCKET)
        .copy(oldFile, newFile);

      if (error) {
        // Nettoyage des copies déjà effectuées
        if (copied.length) {
          await client.storage.from(BUCKET).remove(copied);
        }

        throw error;
      }

      copied.push(newFile);
    }

    // Supprimer les anciens fichiers seulement après copie
    const { error } = await client.storage
      .from(BUCKET)
      .remove(files);

    if (error) {
      throw error;
    }

    alert("Dossier renommé avec succès !");
    await loadFiles();

  } catch (error) {
    alert("Erreur de renommage : " + error.message);
  }
}

// SUPPRIMER UN DOSSIER VIDE

async function deleteFolder(name) {
  if (!confirm(
    `Supprimer le dossier "${name}" ?\n\nSeuls les dossiers vides peuvent être supprimés.`
  )) return;

  const path = `${getCurrentPath()}/${name}`;

  try {
    const items = await listAll(path);

    const hasContent = items.some(item =>
      item.id === null || item.name !== ".keep"
    );

    if (hasContent) {
      alert("Ce dossier n'est pas vide. Supprime d'abord son contenu.");
      return;
    }

    const { error } = await client.storage
      .from(BUCKET)
      .remove([`${path}/.keep`]);

    if (error) throw error;

    await loadFiles();

  } catch (error) {
    alert("Erreur de suppression : " + error.message);
  }
}

// CHOISIR UN DOSSIER DE DESTINATION

async function chooseDestination() {
  try {
    const folders = await getAllFolders();

    const options = ["0 - Mes fichiers"];

    folders.forEach((path, index) => {
      const relativePath = path.slice(currentUser.id.length + 1);

      options.push(`${index + 1} - ${relativePath}`);
    });

    const answer = prompt(
      "Choisis le dossier de destination en indiquant son numéro :\n\n" +
      options.join("\n")
    );

    if (answer === null) return null;

    const index = Number(answer);

    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= options.length
    ) {
      alert("Destination invalide.");
      return null;
    }

    return index === 0 ? currentUser.id : folders[index - 1];

  } catch (error) {
    alert("Impossible de récupérer les dossiers : " + error.message);
    return null;
  }
}

// DÉPLACER UN FICHIER

async function moveFile(path, filename) {
  const destination = await chooseDestination();

  if (!destination) return;

  const newPath = `${destination}/${filename}`;

  if (newPath === path) return;

  const { error: copyError } = await client.storage
    .from(BUCKET)
    .copy(path, newPath);

  if (copyError) {
    alert("Erreur de déplacement : " + copyError.message);
    return;
  }

  const { error: removeError } = await client.storage
    .from(BUCKET)
    .remove([path]);

  if (removeError) {
    alert(
      "Le fichier a été copié, mais l'ancien fichier n'a pas pu être supprimé : " +
      removeError.message
    );
    return;
  }

  await loadFiles();
}

// RECONNAISSANCE DES TYPES DE FICHIERS

function getFileType(filename) {
  const ext = filename.split(".").pop().toLowerCase();

  const types = {
    pdf: ["PDF", "pdf"],
    doc: ["DOC", "word"],
    docx: ["DOC", "word"],
    odt: ["ODT", "word"],

    xls: ["XLS", "excel"],
    xlsx: ["XLS", "excel"],
    csv: ["CSV", "excel"],
    ods: ["ODS", "excel"],

    ppt: ["PPT", "powerpoint"],
    pptx: ["PPT", "powerpoint"],
    odp: ["ODP", "powerpoint"],

    jpg: ["IMG", "image"],
    jpeg: ["IMG", "image"],
    png: ["IMG", "image"],
    gif: ["IMG", "image"],
    webp: ["IMG", "image"],
    svg: ["IMG", "image"],
    heic: ["IMG", "image"],

    mp4: ["VID", "video"],
    mov: ["VID", "video"],
    avi: ["VID", "video"],
    mkv: ["VID", "video"],
    webm: ["VID", "video"],

    mp3: ["MP3", "audio"],
    wav: ["WAV", "audio"],
    flac: ["FLAC", "audio"],
    aac: ["AAC", "audio"],
    m4a: ["M4A", "audio"],

    zip: ["ZIP", "archive"],
    rar: ["RAR", "archive"],
    "7z": ["7Z", "archive"],
    tar: ["TAR", "archive"],
    gz: ["GZ", "archive"],

    txt: ["TXT", "text"],
    md: ["MD", "text"],
    json: ["JSON", "code"],
    html: ["HTML", "code"],
    css: ["CSS", "code"],
    js: ["JS", "code"],
    php: ["PHP", "code"],
    sql: ["SQL", "code"]
  };

  return types[ext] || ["FILE", "other"];
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " o";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " Ko";

  if (bytes < 1024 * 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(1) + " Mo";
  }

  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " Go";
}

// AFFICHAGE DES FICHIERS

function createFileElement(file) {
  const path = `${getCurrentPath()}/${file.name}`;

  const displayName = file.name.replace(
    /^[0-9a-f-]{36}-/i,
    ""
  );

  const [label, type] = getFileType(displayName);

  const item = document.createElement("div");
  item.className = "file-item";

  const icon = document.createElement("div");
  icon.className = `file-type-icon ${type}`;
  icon.textContent = label;

  const info = document.createElement("div");
  info.className = "file-info";

  const name = document.createElement("div");
  name.className = "file-name";
  name.textContent = displayName;

  const size = document.createElement("div");
  size.className = "file-size";
  size.textContent = formatSize(file.metadata?.size || 0);

  info.append(name, size);

  const actions = document.createElement("div");
  actions.className = "file-actions";

  const downloadBtn = document.createElement("button");
  downloadBtn.textContent = "Télécharger";
  downloadBtn.addEventListener("click", () => {
    downloadFile(path, displayName);
  });

  const moveBtn = document.createElement("button");
  moveBtn.textContent = "Déplacer";
  moveBtn.className = "secondary";
  moveBtn.addEventListener("click", () => {
    moveFile(path, displayName);
  });

  const deleteBtn = document.createElement("button");
  deleteBtn.textContent = "Supprimer";
  deleteBtn.className = "delete-btn";
  deleteBtn.addEventListener("click", () => {
    deleteFile(path);
  });

  actions.append(downloadBtn, moveBtn, deleteBtn);
  item.append(icon, info, actions);

  return item;
}

// AFFICHAGE DES DOSSIERS

function createFolderElement(folder) {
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

  const actions = document.createElement("div");
  actions.className = "file-actions";

  const openBtn = document.createElement("button");
  openBtn.textContent = "Ouvrir";
  openBtn.addEventListener("click", () => {
    openFolder(folder.name);
  });

  const renameBtn = document.createElement("button");
  renameBtn.textContent = "Renommer";
  renameBtn.className = "secondary";
  renameBtn.addEventListener("click", () => {
    renameFolder(folder.name);
  });

  const deleteBtn = document.createElement("button");
  deleteBtn.textContent = "Supprimer";
  deleteBtn.className = "delete-btn";
  deleteBtn.addEventListener("click", () => {
    deleteFolder(folder.name);
  });

  actions.append(openBtn, renameBtn, deleteBtn);

  item.append(icon, info, actions);

  item.addEventListener("dblclick", () => {
    openFolder(folder.name);
  });

  return item;
}

// CHARGER LE CONTENU DU DOSSIER

async function loadFiles() {
  if (!currentUser) return;

  fileList.textContent = "Chargement...";
  updateBreadcrumbs();

  try {
    const data = await listAll(getCurrentPath());

    fileList.replaceChildren();

    const folders = data.filter(item => item.id === null);

    const files = data.filter(
      item => item.id !== null && item.name !== ".keep"
    );

    folders.forEach(folder => {
      fileList.appendChild(createFolderElement(folder));
    });

    files.forEach(file => {
      fileList.appendChild(createFileElement(file));
    });

    if (!folders.length && !files.length) {
      fileList.textContent = "Ce dossier est vide.";
    }

  } catch (error) {
    fileList.textContent = "Erreur : " + error.message;
  }
}

// ENVOI DE FICHIERS

selectBtn.addEventListener("click", () => {
  fileInput.click();
});

fileInput.addEventListener("change", async () => {
  const files = Array.from(fileInput.files);

  if (!files.length || !currentUser || busy) return;

  busy = true;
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

      busy = false;
      selectBtn.disabled = false;
      fileInput.value = "";
      return;
    }
  }

  uploadMessage.textContent = "Tous les fichiers ont été envoyés !";

  fileInput.value = "";
  busy = false;
  selectBtn.disabled = false;

  await loadFiles();
});

// TÉLÉCHARGEMENT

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
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// SUPPRESSION D'UN FICHIER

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

// ACTUALISER

refreshBtn.addEventListener("click", loadFiles);

// AUTHENTIFICATION

client.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    showLogin();
  }
});

init();
