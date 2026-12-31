
const BUCKET = "fichiers";
const ACTIVITY_TABLE = "file_activity";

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

const selectAll = document.getElementById("selectAll");
const selectionCount = document.getElementById("selectionCount");
const bulkMoveBtn = document.getElementById("bulkMoveBtn");
const bulkDeleteBtn = document.getElementById("bulkDeleteBtn");
const bulkDownloadBtn = document.getElementById("bulkDownloadBtn");
const sortSelect = document.getElementById("sortSelect");
const moveModal = document.getElementById("moveModal");
const moveForm = document.getElementById("moveForm");
const moveDestinationInput = document.getElementById("moveDestination");
const moveDestinationChoice = document.getElementById("moveDestinationChoice");
const moveModalMessage = document.getElementById("moveModalMessage");
const moveCancelBtn = document.getElementById("moveCancelBtn");

let pendingMoveItems = [];


bulkDownloadBtn.addEventListener("click", downloadSelectedZip);

let currentUser = null;
let currentFolder = [];
let busy = false;
let selectedItems = new Map();
let activityCache = new Map();

function getCurrentPath() {
  return [currentUser.id, ...currentFolder].join("/");
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

function showCloud(user) {
  currentUser = user;
  currentFolder = [];
  selectedItems.clear();

  loginSection.classList.add("hidden");
  cloudSection.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");

  loadFiles();
}

function showLogin() {
  currentUser = null;
  currentFolder = [];
  selectedItems.clear();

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
    selectedItems.clear();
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
      selectedItems.clear();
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
  selectedItems.clear();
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

function sanitizeFileName(filename) {
  return filename
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_");
}

// RETIRER L'UUID DES NOMS AFFICHÉS ET TÉLÉCHARGÉS

function getDisplayFileName(storageName) {
  return storageName.replace(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
    ""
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

// ACTIVITÉ DES FICHIERS

async function loadActivity() {
  activityCache.clear();

  const { data, error } = await client
    .from(ACTIVITY_TABLE)
    .select("*")
    .eq("user_id", currentUser.id);

  if (error) {
    console.error("Chargement des dates impossible :", error.message);
    return;
  }

  (data || []).forEach(row => {
    activityCache.set(row.object_path, row);
  });
}

async function saveActivity(path, values) {
  const previous = activityCache.get(path) || {};

  const row = {
    user_id: currentUser.id,
    object_path: path,
    uploaded_at: values.uploaded_at || previous.uploaded_at || new Date().toISOString(),
    modified_at: values.modified_at || previous.modified_at || new Date().toISOString(),
    last_downloaded_at:
      values.last_downloaded_at !== undefined
        ? values.last_downloaded_at
        : previous.last_downloaded_at || null
  };

  const { error } = await client
    .from(ACTIVITY_TABLE)
    .upsert(row, { onConflict: "user_id,object_path" });

  if (error) {
    console.error("Enregistrement des dates impossible :", error.message);
    return false;
  }

  activityCache.set(path, row);
  return true;
}

async function removeActivity(paths) {
  if (!paths.length) return;

  const { error } = await client
    .from(ACTIVITY_TABLE)
    .delete()
    .eq("user_id", currentUser.id)
    .in("object_path", paths);

  if (error) {
    console.error("Suppression des dates impossible :", error.message);
  }

  paths.forEach(path => activityCache.delete(path));
}

async function moveActivity(oldPath, newPath) {
  const old = activityCache.get(oldPath);

  if (old) {
    await saveActivity(newPath, {
      uploaded_at: old.uploaded_at,
      modified_at: old.modified_at,
      last_downloaded_at: old.last_downloaded_at
    });
  }

  await removeActivity([oldPath]);
}

function getFileDates(file, path) {
  const activity = activityCache.get(path);

  return {
    uploaded: activity?.uploaded_at || file.created_at || null,
    modified: activity?.modified_at || file.updated_at || file.created_at || null,
    downloaded: activity?.last_downloaded_at || null
  };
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
    .upload(path, new Blob([""], { type: "text/plain" }), {
      contentType: "text/plain",
      upsert: false
    });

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

// COLLECTER TOUS LES OBJETS D'UN DOSSIER

async function collectObjects(path, result = []) {
  const items = await listAll(path);

  for (const item of items) {
    const itemPath = `${path}/${item.name}`;

    if (item.id === null) {
      await collectObjects(itemPath, result);
    } else {
      result.push(itemPath);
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
    alert("Un élément portant ce nom existe déjà.");
    return;
  }

  try {
    const files = await collectObjects(oldPath);
    const copied = [];

    for (const oldFile of files) {
      const newFile = newPath + oldFile.slice(oldPath.length);

      const { error } = await client.storage.from(BUCKET).copy(oldFile, newFile);

      if (error) {
        if (copied.length) {
          await client.storage.from(BUCKET).remove(copied);
        }
        throw error;
      }

      copied.push(newFile);
    }

    const { error } = await client.storage.from(BUCKET).remove(files);
    if (error) throw error;

    for (let i = 0; i < files.length; i++) {
      await moveActivity(files[i], copied[i]);
    }

    alert("Dossier renommé avec succès !");
    await loadFiles();

  } catch (error) {
    alert("Erreur de renommage : " + error.message);
  }
}

// RENOMMER UN FICHIER

async function renameFile(path, oldName) {
  let newName = prompt("Nouveau nom du fichier :", oldName);

  if (newName === null) return;

  newName = newName.trim();

  if (!newName || /[\/\\<>:"|?*\u0000-\u001F]/.test(newName)) {
    alert("Nom de fichier invalide.");
    return;
  }

  // Conserver l'extension si elle a été oubliée.
  const oldExtension = oldName.includes(".")
    ? oldName.slice(oldName.lastIndexOf("."))
    : "";

  if (oldExtension && !newName.includes(".")) {
    newName += oldExtension;
  }

  if (newName === oldName) return;

  const parentPath = path.slice(0, path.lastIndexOf("/"));
  const newPath = `${parentPath}/${crypto.randomUUID()}-${sanitizeFileName(newName)}`;

  try {
    const siblings = await listAll(parentPath);

    const existing = siblings.some(item => {
      if (item.name === path.split("/").pop()) return false;

      const displayName = getDisplayFileName(item.name);
      return displayName.toLowerCase() === newName.toLowerCase();
    });

    if (existing) {
      alert("Un fichier portant déjà ce nom existe dans ce dossier.");
      return;
    }

    const { error: copyError } = await client.storage
      .from(BUCKET)
      .copy(path, newPath);

    if (copyError) throw copyError;

    const { error: removeError } = await client.storage
      .from(BUCKET)
      .remove([path]);

    if (removeError) {
      await client.storage.from(BUCKET).remove([newPath]);
      throw removeError;
    }

    await moveActivity(path, newPath);

    selectedItems.delete(path);

    alert("Fichier renommé avec succès !");
    await loadFiles();

  } catch (error) {
    alert("Erreur lors du renommage : " + error.message);
  }
}

// SUPPRIMER UN DOSSIER

async function deleteFolder(name) {
  const path = `${getCurrentPath()}/${name}`;

  if (!confirm(`Supprimer le dossier "${name}" et tout son contenu ?`)) return;

  try {
    const objects = await collectObjects(path);

    for (let i = 0; i < objects.length; i += 100) {
      const batch = objects.slice(i, i + 100);
      const { error } = await client.storage.from(BUCKET).remove(batch);
      if (error) throw error;
    }

    await removeActivity(objects);
    await loadFiles();

  } catch (error) {
    alert("Erreur de suppression : " + error.message);
  }
}

// DÉPLACEMENT : BOÎTE DE DIALOGUE ET DESTINATION

function showMoveDialog(items) {
  pendingMoveItems = items;
  moveDestinationInput.value = "";
  moveDestinationChoice.innerHTML = "";
  moveDestinationChoice.classList.add("hidden");
  moveModalMessage.textContent =
    "Saisis simplement le nom du dossier, même s’il se trouve dans un sous-dossier.";
  moveModal.classList.remove("hidden");
  moveDestinationInput.focus();
}

function closeMoveDialog() {
  moveModal.classList.add("hidden");
  pendingMoveItems = [];
  moveForm.reset();
  moveDestinationChoice.innerHTML = "";
  moveDestinationChoice.classList.add("hidden");
}

async function resolveDestination(folderInput, excludedPaths = []) {
  const value = folderInput.trim().replace(/^\/+|\/+$/g, "");

  // Une saisie vide, "/" ou "Mes fichiers" désigne la racine.
  if (!value || value.toLowerCase() === "mes fichiers") {
    return currentUser.id;
  }

  const folders = await getAllFolders();
  const relativePath = value.replace(/\\/g, "/");
  const exactPath = `${currentUser.id}/${relativePath}`;

  let destination = null;

  // Priorité au chemin relatif exact depuis la racine du cloud.
  if (folders.includes(exactPath)) {
    destination = exactPath;
  } else {
    // Accepte aussi le nom simple d'un dossier s'il est unique.
    const matches = folders.filter(path =>
      path.split("/").pop().toLowerCase() === relativePath.toLowerCase()
    );

    if (matches.length === 1) {
      destination = matches[0];
    } else if (matches.length > 1) {
      const error = new Error("Plusieurs dossiers portent ce nom. Choisis la bonne destination dans la liste ci-dessous.");
      error.matches = matches;
      throw error;
    }
  }

  if (!destination) {
    throw new Error(
      "Ce dossier n'existe pas. Vérifie son nom ou indique son chemin depuis Mes fichiers."
    );
  }

  if (excludedPaths.some(path =>
    destination === path || destination.startsWith(path + "/")
  )) {
    throw new Error(
      "Impossible de déplacer un dossier dans lui-même ou dans l'un de ses sous-dossiers."
    );
  }

  return destination;
}

async function moveItems(items) {
  if (!items.length) return;
  showMoveDialog(items);
}

moveCancelBtn.addEventListener("click", closeMoveDialog);

moveDestinationInput.addEventListener("input", () => {
  moveDestinationChoice.innerHTML = "";
  moveDestinationChoice.classList.add("hidden");
});

moveModal.addEventListener("click", event => {
  if (event.target === moveModal) closeMoveDialog();
});

moveForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (!pendingMoveItems.length) return;

  const items = [...pendingMoveItems];
  const folderPaths = items
    .filter(item => item.kind === "folder")
    .map(item => item.path);

  const destinationValue = moveDestinationChoice.classList.contains("hidden")
    ? moveDestinationInput.value
    : moveDestinationChoice.value;

  moveModalMessage.textContent = "Vérification du dossier de destination...";
  moveForm.querySelector('button[type="submit"]').disabled = true;

  try {
    const destination = await resolveDestination(destinationValue, folderPaths);
    closeMoveDialog();
    await performMoveItems(items, destination);
  } catch (error) {
    moveModalMessage.textContent = error.message;

    if (error.matches && error.matches.length) {
      moveDestinationChoice.innerHTML = "";

      for (const path of error.matches) {
        const option = document.createElement("option");
        option.value = path;
        option.textContent = path.slice(currentUser.id.length + 1);
        moveDestinationChoice.appendChild(option);
      }

      moveDestinationChoice.classList.remove("hidden");
      moveDestinationChoice.focus();
    }
  } finally {
    const submitButton = moveForm.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = false;
  }
});

async function performMoveItems(items, destination) {
  const transfers = [];

  try {
    for (const item of items) {
      if (item.kind === "file") {
        transfers.push({
          oldPath: item.path,
          newPath: `${destination}/${item.path.split("/").pop()}`
        });
      } else {
        const objects = await collectObjects(item.path);

        for (const oldPath of objects) {
          transfers.push({
            oldPath,
            newPath: `${destination}/${item.name}${oldPath.slice(item.path.length)}`
          });
        }
      }
    }

    if (!transfers.length) {
      alert("Aucun fichier à déplacer.");
      return;
    }

    const newPaths = transfers.map(item => item.newPath);

    if (new Set(newPaths).size !== newPaths.length) {
      alert("Plusieurs éléments ont le même nom à destination.");
      return;
    }

    // Vérifier qu'aucun fichier de destination n'existe déjà.
    const destinationObjects = await collectObjects(destination);
    const existingPaths = new Set(destinationObjects);

    if (newPaths.some(path => existingPaths.has(path))) {
      alert("Un fichier portant déjà le même nom existe dans le dossier de destination.");
      return;
    }

    // Vérifier également les dossiers de destination déjà présents.
    for (const item of items) {
      if (item.kind !== "folder") continue;
      const targetFolder = `${destination}/${item.name}`;
      const allFolders = await getAllFolders();
      if (allFolders.includes(targetFolder)) {
        alert(`Un dossier nommé "${item.name}" existe déjà dans la destination.`);
        return;
      }
    }

    const copied = [];

    for (const transfer of transfers) {
      const { error } = await client.storage
        .from(BUCKET)
        .copy(transfer.oldPath, transfer.newPath);

      if (error) {
        if (copied.length) {
          await client.storage.from(BUCKET).remove(copied);
        }
        throw error;
      }

      copied.push(transfer.newPath);
    }

    const oldPaths = transfers.map(item => item.oldPath);

    for (let i = 0; i < oldPaths.length; i += 100) {
      const batch = oldPaths.slice(i, i + 100);
      const { error } = await client.storage.from(BUCKET).remove(batch);

      if (error) {
        alert("Les copies ont été créées, mais certains fichiers d'origine n'ont pas pu être supprimés. Vérifie les deux emplacements avant de recommencer.");
        return;
      }
    }

    for (const transfer of transfers) {
      await moveActivity(transfer.oldPath, transfer.newPath);
    }

    selectedItems.clear();
    await loadFiles();
    alert("Déplacement terminé.");

  } catch (error) {
    alert("Erreur de déplacement : " + error.message);
  }
}

// SÉLECTION MULTIPLE

function updateSelectionUI() {
  const count = selectedItems.size;

  selectionCount.textContent =
    `${count} élément${count > 1 ? "s" : ""} sélectionné${count > 1 ? "s" : ""}`;

  bulkDownloadBtn.disabled = count === 0;
  bulkMoveBtn.disabled = count === 0;
  bulkDeleteBtn.disabled = count === 0;

  const checkboxes = fileList.querySelectorAll(".item-checkbox");
  const checked = [...checkboxes].filter(input => input.checked).length;

  selectAll.checked = checkboxes.length > 0 && checked === checkboxes.length;
  selectAll.indeterminate = checked > 0 && checked < checkboxes.length;
}

function toggleSelection(item, checked) {
  if (checked) {
    selectedItems.set(item.path, item);
  } else {
    selectedItems.delete(item.path);
  }

  updateSelectionUI();
}

selectAll.addEventListener("change", () => {
  const checkboxes = fileList.querySelectorAll(".item-checkbox");

  checkboxes.forEach(input => {
    input.checked = selectAll.checked;

    const item = JSON.parse(input.dataset.item);

    if (selectAll.checked) {
      selectedItems.set(item.path, item);
    } else {
      selectedItems.delete(item.path);
    }
  });

  updateSelectionUI();
});

bulkMoveBtn.addEventListener("click", async () => {
  const items = [...selectedItems.values()];
  await moveItems(items);
});

bulkDeleteBtn.addEventListener("click", async () => {
  const items = [...selectedItems.values()];
  if (!items.length) return;

  if (!confirm(`Supprimer définitivement les ${items.length} élément(s) sélectionné(s) et leur contenu ?`)) {
    return;
  }

  try {
    let objects = [];

    for (const item of items) {
      if (item.kind === "file") {
        objects.push(item.path);
      } else {
        objects = objects.concat(await collectObjects(item.path));
      }
    }

    objects = [...new Set(objects)];

    for (let i = 0; i < objects.length; i += 100) {
      const batch = objects.slice(i, i + 100);
      const { error } = await client.storage.from(BUCKET).remove(batch);
      if (error) throw error;
    }

    await removeActivity(objects);
    selectedItems.clear();
    await loadFiles();

  } catch (error) {
    alert("Erreur de suppression : " + error.message);
  }
});

// RECONNAISSANCE DES TYPES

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

// ÉLÉMENTS DE SÉLECTION

function createCheckbox(item) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "item-checkbox";
  checkbox.dataset.item = JSON.stringify(item);
  checkbox.checked = selectedItems.has(item.path);

  checkbox.addEventListener("change", () => {
    toggleSelection(item, checkbox.checked);
  });

  return checkbox;
}

// AFFICHAGE DES FICHIERS

function createFileElement(file) {
  const path = `${getCurrentPath()}/${file.name}`;
  const displayName = getDisplayFileName(file.name);
  const [label, type] = getFileType(displayName);
  const dates = getFileDates(file, path);

  const item = document.createElement("div");
  item.className = "file-item";

  const selection = createCheckbox({
    kind: "file",
    path,
    name: file.name
  });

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

  const datesBox = document.createElement("div");
  datesBox.className = "file-dates";

  [
    ["Transféré", dates.uploaded],
    ["Modifié", dates.modified],
    ["Téléchargé", dates.downloaded]
  ].forEach(([labelText, value]) => {
    const line = document.createElement("div");
    line.className = "file-date-line";

    const labelElement = document.createElement("span");
    labelElement.textContent = labelText + " : ";

    const valueElement = document.createElement("span");
    valueElement.textContent = formatDate(value);

    line.append(labelElement, valueElement);
    datesBox.appendChild(line);
  });

  const actions = document.createElement("div");
  actions.className = "file-actions";

  const downloadBtn = document.createElement("button");
  downloadBtn.textContent = "Télécharger";
  downloadBtn.addEventListener("click", () => downloadFile(path, displayName));

  const moveBtn = document.createElement("button");
  moveBtn.textContent = "Déplacer";
  moveBtn.className = "secondary";
  moveBtn.addEventListener("click", () => {
    moveItems([{ kind: "file", path, name: file.name }]);
  });

  const renameBtn = document.createElement("button");
  renameBtn.textContent = "Renommer";
  renameBtn.className = "secondary";
  renameBtn.addEventListener("click", () => {
    renameFile(path, displayName);
  });

  const deleteBtn = document.createElement("button");
  deleteBtn.textContent = "Supprimer";
  deleteBtn.className = "delete-btn";
  deleteBtn.addEventListener("click", () => deleteFile(path));

  actions.append(downloadBtn, renameBtn, moveBtn, deleteBtn);
  item.append(selection, icon, info, datesBox, actions);

  return item;
}

// AFFICHAGE DES DOSSIERS

function createFolderElement(folder) {
  const path = `${getCurrentPath()}/${folder.name}`;

  const item = document.createElement("div");
  item.className = "file-item folder-item";

  const selection = createCheckbox({
    kind: "folder",
    path,
    name: folder.name
  });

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
  openBtn.addEventListener("click", () => openFolder(folder.name));

  const renameBtn = document.createElement("button");
  renameBtn.textContent = "Renommer";
  renameBtn.className = "secondary";
  renameBtn.addEventListener("click", () => renameFolder(folder.name));

  const deleteBtn = document.createElement("button");
  deleteBtn.textContent = "Supprimer";
  deleteBtn.className = "delete-btn";
  deleteBtn.addEventListener("click", () => deleteFolder(folder.name));

  actions.append(openBtn, renameBtn, deleteBtn);
  item.append(selection, icon, info, actions);

  item.addEventListener("dblclick", (event) => {
    if (event.target.closest("button, input")) return;
    openFolder(folder.name);
  });

  return item;
}

// TRI

function sortItems(folders, files) {
  const [field, direction] = sortSelect.value.split("-");
  const multiplier = direction === "asc" ? 1 : -1;

  folders.sort((a, b) =>
    a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
  );

  files.sort((a, b) => {
    const pathA = `${getCurrentPath()}/${a.name}`;
    const pathB = `${getCurrentPath()}/${b.name}`;

    let valueA;
    let valueB;

    if (field === "name") {
      valueA = getDisplayFileName(a.name).toLowerCase();
      valueB = getDisplayFileName(b.name).toLowerCase();

      return valueA.localeCompare(valueB, "fr") * multiplier;
    }

    const datesA = getFileDates(a, pathA);
    const datesB = getFileDates(b, pathB);

    if (field === "uploaded") {
      valueA = datesA.uploaded;
      valueB = datesB.uploaded;
    } else if (field === "modified") {
      valueA = datesA.modified;
      valueB = datesB.modified;
    } else {
      valueA = datesA.downloaded;
      valueB = datesB.downloaded;
    }

    const timeA = valueA ? new Date(valueA).getTime() : 0;
    const timeB = valueB ? new Date(valueB).getTime() : 0;

    return (timeA - timeB) * multiplier;
  });

  return { folders, files };
}

sortSelect.addEventListener("change", loadFiles);

// CHARGER LE CONTENU

async function loadFiles() {
  if (!currentUser) return;

  fileList.textContent = "Chargement...";
  updateBreadcrumbs();

  try {
    await loadActivity();

    const data = await listAll(getCurrentPath());

    fileList.replaceChildren();

    const folders = data.filter(item => item.id === null);
    const files = data.filter(item =>
      item.id !== null && item.name !== ".keep"
    );

    const sorted = sortItems(folders, files);

    sorted.folders.forEach(folder => {
      fileList.appendChild(createFolderElement(folder));
    });

    sorted.files.forEach(file => {
      fileList.appendChild(createFileElement(file));
    });

    if (!folders.length && !files.length) {
      fileList.textContent = "Ce dossier est vide.";
    }

    updateSelectionUI();

  } catch (error) {
    fileList.textContent = "Erreur : " + error.message;
  }
}

// ENVOI DE FICHIERS

selectBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", async () => {
  const files = Array.from(fileInput.files);

  if (!files.length || !currentUser || busy) return;

  busy = true;
  selectBtn.disabled = true;

  for (const file of files) {
    uploadMessage.textContent = "Envoi de " + file.name + "...";

    const safeName = sanitizeFileName(file.name);
    const path = `${getCurrentPath()}/${crypto.randomUUID()}-${safeName}`;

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

    await saveActivity(path, {
      uploaded_at: new Date().toISOString(),
      modified_at: new Date().toISOString(),
      last_downloaded_at: null
    });
  }

  uploadMessage.textContent = "Tous les fichiers ont été envoyés !";

  fileInput.value = "";
  busy = false;
  selectBtn.disabled = false;

  await loadFiles();
});

// TÉLÉCHARGEMENT INDIVIDUEL

async function downloadFile(path, filename) {
  const { data, error } = await client.storage
    .from(BUCKET)
    .download(path);

  if (error) {
    alert("Erreur de téléchargement : " + error.message);
    return;
  }

  const now = new Date().toISOString();
  const previous = activityCache.get(path);

  await saveActivity(path, {
    uploaded_at: previous?.uploaded_at,
    modified_at: previous?.modified_at,
    last_downloaded_at: now
  });

  const url = URL.createObjectURL(data);
  const link = document.createElement("a");

  link.href = url;
  link.download = getDisplayFileName(filename);

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);

  await loadFiles();
}

// TÉLÉCHARGEMENT MULTIPLE EN ZIP

async function downloadSelectedZip() {
  const items = [...selectedItems.values()];

  if (!items.length) return;

  if (typeof JSZip === "undefined") {
    alert("La bibliothèque ZIP n'a pas pu être chargée. Vérifie ta connexion Internet.");
    return;
  }

  bulkDownloadBtn.disabled = true;
  bulkDownloadBtn.textContent = "Préparation du ZIP...";

  try {
    const zip = new JSZip();
    const filesToDownload = [];

    for (const item of items) {
      if (item.kind === "file") {
        filesToDownload.push({
          path: item.path,
          zipName: getDisplayFileName(item.name)
        });

      } else {
        const objects = await collectObjects(item.path);

        for (const path of objects) {
          // Ne pas inclure les fichiers techniques .keep.
          if (path.split("/").pop() === ".keep") continue;

          const relativePath = path.slice(item.path.length + 1);
          const pathParts = relativePath.split("/");

          // Retirer l'UUID du nom du fichier, sans modifier les dossiers.
          pathParts[pathParts.length - 1] = getDisplayFileName(
            pathParts[pathParts.length - 1]
          );

          filesToDownload.push({
            path,
            zipName: `${item.name}/${pathParts.join("/")}`
          });
        }
      }
    }

    if (!filesToDownload.length) {
      alert("Aucun fichier à télécharger dans la sélection.");
      return;
    }

    for (let i = 0; i < filesToDownload.length; i++) {
      const file = filesToDownload[i];

      bulkDownloadBtn.textContent =
        `Téléchargement ${i + 1}/${filesToDownload.length}...`;

      const { data, error } = await client.storage
        .from(BUCKET)
        .download(file.path);

      if (error) throw error;

      zip.file(file.zipName, data);

      const previous = activityCache.get(file.path);

      await saveActivity(file.path, {
        uploaded_at: previous?.uploaded_at,
        modified_at: previous?.modified_at,
        last_downloaded_at: new Date().toISOString()
      });
    }

    bulkDownloadBtn.textContent = "Création du ZIP...";

    const blob = await zip.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: {
        level: 5
      }
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `MiniCloud_${new Date().toISOString().slice(0, 10)}.zip`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 3000);

    await loadFiles();

  } catch (error) {
    alert("Erreur lors de la création du ZIP : " + error.message);

  } finally {
    bulkDownloadBtn.disabled = selectedItems.size === 0;
    bulkDownloadBtn.textContent = "Télécharger la sélection (ZIP)";
  }
}

// SUPPRESSION D'UN FICHIER

async function deleteFile(path) {
  if (!confirm("Veux-tu vraiment supprimer ce fichier ?")) return;

  const { error } = await client.storage.from(BUCKET).remove([path]);

  if (error) {
    alert("Erreur : " + error.message);
    return;
  }

  await removeActivity([path]);
  selectedItems.delete(path);
  await loadFiles();
}

// ACTUALISER

refreshBtn.addEventListener("click", loadFiles);

// AUTHENTIFICATION

client.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") {
    showLogin();
  }
});

init();
