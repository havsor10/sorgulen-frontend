(function () {
  "use strict";
  const BACKEND_URL = (window.CONFIG && window.CONFIG.API_BASE_URL) || "https://sorgulen-backend-2.onrender.com/api";
  const MAX_IMAGES = 4;
  const MAX_ROUNDS = 1;
  const MAX_FOLLOW_UP_QUESTIONS = 3;

  const imagesWrap = document.getElementById("peImages");
  const addBtn = document.getElementById("peAdd");
  const fileInput = document.getElementById("peFile");
  const submitBtn = document.getElementById("peSubmit");
  const msgBox = document.getElementById("peMsg");
  const questionsWrap = document.getElementById("peQuestions");
  const questionFields = document.getElementById("peQuestionFields");
  const categoryEl = document.getElementById("peCategory");
  const summaryEl = document.getElementById("peSummary");
  const pathChoice = document.getElementById("pePathChoice");
  const pathButtons = Array.from(document.querySelectorAll("[data-followup]"));
  const successText = document.getElementById("peSuccessText");

  let imageData = [];
  let uploadedImageUrls = [];
  let round = 0;
  let category = "annet";
  let categoryLabel = "Annet oppdrag";
  let intakeSummary = "";
  let intakeComplete = false;
  let followUpMode = "";
  let stage = 1;
  let sending = false;
  let questionsUnavailable = false;
  let lastJob = "";
  const questions = [];
  const answers = new Map();
  const get = id => document.getElementById(id);
  const backBtn = get("peBack");
  const supportedServices = new Set(["Takrennevask og rens", "Vask av søppeldunker", "Diverse arbeid"]);
  const requestedService = new URLSearchParams(window.location.search).get("service");
  const service = supportedServices.has(requestedService) ? requestedService : "";
  if (service) {
    get("peService").textContent = "Valgt tjeneste: " + service;
    get("peService").hidden = false;
  }

  function description() {
    const entered = get("peDesc").value.trim();
    return service ? service + ": " + entered : entered;
  }

  function invalidateQuestions() {
    round = 0;
    category = "annet";
    categoryLabel = "Annet oppdrag";
    intakeSummary = "";
    intakeComplete = false;
    questionsUnavailable = false;
    questions.length = 0;
    answers.clear();
    questionFields.textContent = "";
    questionsWrap.classList.add("pe-hidden");
    summaryEl.style.display = "none";
  }

  addBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async (event) => {
    for (const file of Array.from(event.target.files || [])) {
      if (imageData.length >= MAX_IMAGES) break;
      if (!file.type.startsWith("image/")) continue;
      try { imageData.push(await fileToDataUri(file)); } catch (_) {}
    }
    fileInput.value = "";
    uploadedImageUrls = [];
    invalidateQuestions();
    renderThumbs();
  });

  function fileToDataUri(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function renderThumbs() {
    imagesWrap.querySelectorAll(".pe-thumb").forEach((node) => node.remove());
    imageData.forEach((uri, index) => {
      const thumb = document.createElement("div");
      thumb.className = "pe-thumb";
      const img = document.createElement("img");
      img.src = uri;
      img.alt = `Valgt bilde ${index + 1}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Fjern bilde");
      remove.addEventListener("click", () => {
        imageData.splice(index, 1);
        uploadedImageUrls = [];
        invalidateQuestions();
        renderThumbs();
      });
      thumb.append(img, remove);
      imagesWrap.insertBefore(thumb, addBtn);
    });
    addBtn.style.display = imageData.length >= MAX_IMAGES ? "none" : "flex";
  }

  function showError(text) {
    msgBox.textContent = text;
    msgBox.classList.remove("pe-hidden");
    msgBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function clearError() {
    msgBox.classList.add("pe-hidden");
    msgBox.textContent = "";
  }

  function updateProgress(step) {
    ["peStep1", "peStep2", "peStep3"].forEach((id, index) => {
      const el = document.getElementById(id);
      el.classList.toggle("active", index + 1 === step);
      el.classList.toggle("done", index + 1 < step);
      if (index + 1 === step) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    });
  }

  function updateChoice() {
    const showQuestions = followUpMode === "questions" && questions.length > 0;
    questionsWrap.classList.toggle("pe-hidden", !showQuestions);
    summaryEl.style.display = showQuestions && intakeSummary ? "block" : "none";
    pathButtons.forEach((button) => {
      const selected = button.dataset.followup === followUpMode;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    if (stage === 2) {
      submitBtn.disabled = sending || !followUpMode;
      submitBtn.textContent = followUpMode === "questions" && round === 0
        ? "Vis spørsmål"
        : "Neste: Kontaktopplysninger";
    }
  }

  function showStage(next) {
    stage = next;
    const groups = ["peDescribe", "peClarify", "peContact"];
    groups.forEach((id, index) => get(id).classList.toggle("pe-hidden", index + 1 !== stage));
    pathChoice.classList.toggle("pe-hidden", stage !== 2);
    backBtn.classList.toggle("pe-hidden", stage === 1);
    submitBtn.classList.remove("pe-loading");
    submitBtn.disabled = sending;
    updateProgress(stage);
    if (stage === 1) submitBtn.textContent = "Neste: Avklar jobben";
    if (stage === 2) updateChoice();
    if (stage === 3) {
      const review = [description(), get("peAddress").value.trim(), get("peTiming").value, imageData.length ? "Vedlegg: " + imageData.length + " bilde(r)" : ""].filter(Boolean);
      get("peReview").textContent = review.join("\n");
      submitBtn.textContent = "Send forespørsel";
    }
    get(groups[stage - 1] + "Heading").focus();
  }

  backBtn.addEventListener("click", () => {
    if (sending || stage < 2) return;
    clearError();
    showStage(stage - 1);
  });

  pathButtons.forEach((button) => {
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (sending) return;
      followUpMode = button.dataset.followup;
      clearError();
      updateChoice();
    });
  });

  function validateFields(fields) {
    for (const [id, message, checkFormat] of fields) {
      const field = get(id);
      if ((message && !field.value.trim()) || (checkFormat && !field.checkValidity())) {
        showError((field.value.trim() ? "" : message) || field.validationMessage);
        field.focus();
        return false;
      }
    }
    return true;
  }

  function fixedAnswers() {
    return [{
      id: "onsket_tidspunkt",
      type: "valg",
      question: "Når ønsker kunden jobben utført?",
      answer: document.getElementById("peTiming").value.trim()
    }];
  }

  function allAnswers() {
    return fixedAnswers().concat((followUpMode === "questions" ? questions : []).map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
      answer: answers.get(q.id) || ""
    })).filter((item) => item.answer));
  }

  function validateQuestions() {
    let firstMissing = null;
    questionFields.querySelectorAll(".pe-question").forEach((field) => {
      const id = field.dataset.qid;
      const q = questions.find((item) => item.id === id);
      const missing = q && q.required !== false && !String(answers.get(id) || "").trim();
      field.querySelector(".pe-question-error")?.remove();
      if (missing) {
        const error = document.createElement("div");
        error.className = "pe-question-error";
        error.textContent = "Svar på dette før du fortsetter.";
        field.appendChild(error);
        if (!firstMissing) firstMissing = field;
      }
    });
    if (firstMissing) {
      showError("Svar på de markerte spørsmålene. De trengs for å vurdere jobben.");
      firstMissing.scrollIntoView({ behavior: "smooth", block: "center" });
      return false;
    }
    return true;
  }

  function renderQuestion(q) {
    const field = document.createElement("div");
    field.className = "pe-question";
    field.dataset.qid = q.id;

    const isChoice = q.type === "ja_nei" || q.type === "valg";
    const label = document.createElement(isChoice ? "p" : "label");
    label.id = "pe-question-label-" + questions.indexOf(q);
    label.textContent = q.question;
    if (q.required !== false) {
      const req = document.createElement("span");
      req.className = "pe-required";
      req.textContent = " *";
      label.appendChild(req);
    }
    field.appendChild(label);

    if (q.type === "ja_nei" || q.type === "valg") {
      const options = q.type === "ja_nei" ? ["Ja", "Nei"] : (Array.isArray(q.options) ? q.options : []);
      const grid = document.createElement("div");
      grid.className = "pe-choice-grid";
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-labelledby", label.id);
      options.forEach((value) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pe-choice";
        button.textContent = value;
        if (answers.get(q.id) === value) button.classList.add("selected");
        button.setAttribute("aria-pressed", String(answers.get(q.id) === value));
        button.addEventListener("click", () => {
          answers.set(q.id, value);
          grid.querySelectorAll(".pe-choice").forEach((item) => {
            item.classList.toggle("selected", item === button);
            item.setAttribute("aria-pressed", String(item === button));
          });
          field.querySelector(".pe-question-error")?.remove();
          clearError();
        });
        grid.appendChild(button);
      });
      field.appendChild(grid);
    } else {
      const input = document.createElement("input");
      input.className = "pe-input";
      input.id = label.id + "-input";
      label.htmlFor = input.id;
      input.type = q.type === "tall" ? "number" : "text";
      if (q.type === "tall") {
        input.min = "0";
        input.step = "any";
      }
      input.placeholder = q.unit ? `Svar i ${q.unit}` : "Skriv kort svar";
      input.value = answers.get(q.id) || "";
      input.addEventListener("input", () => {
        answers.set(q.id, input.value);
        field.querySelector(".pe-question-error")?.remove();
        clearError();
      });
      field.appendChild(input);
    }
    return field;
  }

  function renderQuestions() {
    questionFields.innerHTML = "";
    questions.forEach((q) => questionFields.appendChild(renderQuestion(q)));
    if (questions.length) {
      questionsWrap.classList.remove("pe-hidden");
      categoryEl.textContent = categoryLabel;
      updateProgress(2);
    }
  }

  function addQuestions(incoming) {
    const known = new Set(questions.map((q) => q.id));
    let added = 0;
    (Array.isArray(incoming) ? incoming : []).slice(0, MAX_FOLLOW_UP_QUESTIONS).forEach((q) => {
      if (questions.length >= MAX_FOLLOW_UP_QUESTIONS) return;
      if (!q || !q.id || known.has(q.id) || answers.has(q.id)) return;
      known.add(q.id);
      questions.push(q);
      added += 1;
    });
    renderQuestions();
    return added;
  }

  async function requestQuestions(nextRound) {
    const body = {
      description: description(),
      customerAddress: document.getElementById("peAddress").value.trim(),
      answers: allAnswers(),
      round: nextRound,
      website: document.getElementById("peWebsite").value
    };
    if (uploadedImageUrls.length) body.uploadedImageUrls = uploadedImageUrls;
    else body.images = imageData;

    const response = await fetch(BACKEND_URL + "/requests/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? {signal: AbortSignal.timeout(15000)} : {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Kunne ikke kontrollere opplysningene.");

    if (Array.isArray(data.imageUrls)) uploadedImageUrls = data.imageUrls;
    category = data.category || category;
    categoryLabel = data.categoryLabel || categoryLabel;
    intakeSummary = data.summary || intakeSummary;
    intakeComplete = Boolean(data.complete);

    if (intakeSummary) {
      summaryEl.style.display = "block";
      summaryEl.textContent = intakeSummary;
    }
    return Array.isArray(data.questions) ? data.questions : [];
  }

  async function sendRequest() {
    updateProgress(3);
    submitBtn.disabled = true;
    submitBtn.textContent = "Sender…";

    const body = {
      customerName: document.getElementById("peName").value.trim(),
      customerPhone: document.getElementById("pePhone").value.trim(),
      customerEmail: document.getElementById("peEmail").value.trim(),
      customerAddress: document.getElementById("peAddress").value.trim(),
      description: description(),
      website: document.getElementById("peWebsite").value,
      answers: allAnswers(),
      serviceCategory: category,
      serviceCategoryLabel: categoryLabel,
      intakeSummary: followUpMode === "questions" ? intakeSummary : "",
      intakeMethod: followUpMode || "questions",
      intakeRounds: followUpMode === "questions" ? round : 0,
      intakeComplete: followUpMode === "questions" ? (intakeComplete || round >= MAX_ROUNDS) : false
    };
    if (uploadedImageUrls.length) body.uploadedImageUrls = uploadedImageUrls;
    else body.images = imageData;

    const response = await fetch(BACKEND_URL + "/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Noe gikk galt. Prøv igjen.");

    if (successText) {
      successText.textContent = followUpMode === "call_visit"
        ? "Vi kontakter deg på telefon for å avklare jobben, og avtaler befaring dersom det er den beste måten å vurdere oppdraget på."
        : "Vi har fått både beskrivelsen og avklaringene dine. Det gir oss et bedre grunnlag for å vurdere jobben og prisen.";
    }
    document.getElementById("peFormWrap").classList.add("pe-hidden");
    document.getElementById("peSuccess").classList.remove("pe-hidden");
    get("peSuccessHeading").focus();
  }

  submitBtn.addEventListener("click", async () => {
    if (sending) return;
    clearError();

    if (stage === 1) {
      if (!validateFields([
        ["peDesc", "Beskriv hva du trenger hjelp med."],
        ["peAddress", "Fyll inn adressen der jobben skal utføres."],
        ["peTiming", "Velg når du ønsker jobben utført."]
      ])) return;
      const currentJob = JSON.stringify([description(), get("peAddress").value.trim(), get("peTiming").value]);
      if (currentJob !== lastJob) {
        invalidateQuestions();
        lastJob = currentJob;
      }
      showStage(2);
      return;
    }

    if (stage === 2) {
      if (!followUpMode) return;
      if (followUpMode === "call_visit") {
        showStage(3);
        return;
      }
      if (round >= MAX_ROUNDS) {
        if (questions.length && !validateQuestions()) return;
        intakeComplete = true;
        showStage(3);
        return;
      }
      sending = true;
      submitBtn.disabled = true;
      backBtn.disabled = true;
      submitBtn.classList.add("pe-loading");
      submitBtn.textContent = "Finner relevante spørsmål …";
      try {
        const nextRound = round + 1;
        const incoming = await requestQuestions(nextRound);
        round = nextRound;
        questionsUnavailable = false;
        const added = addQuestions(incoming);
        sending = false;
        if (!added) { intakeComplete = true; showStage(3); }
        else {
          updateChoice();
          questionsWrap.scrollIntoView({ block: "nearest" });
          questionsWrap.querySelector("button,input")?.focus();
        }
      } catch (_) {
        sending = false;
        questionsUnavailable = true;
        updateChoice();
        showError("Vi fikk ikke hentet spørsmålene. Det du har fylt inn er beholdt. Prøv igjen, eller velg «Ring meg / avtal befaring».");
      } finally {
        sending = false;
        backBtn.disabled = false;
        submitBtn.classList.remove("pe-loading");
        if (stage === 2 && questionsUnavailable) submitBtn.textContent = "Prøv å hente spørsmål igjen";
      }
      return;
    }

    if (!validateFields([
      ["peName", "Fyll inn navnet ditt."],
      ["pePhone", "Fyll inn telefonnummeret ditt."],
      ["peEmail", "", true]
    ])) return;
    sending = true;
    backBtn.disabled = true;
    try {
      await sendRequest();
    } catch (_) {
      showError("Vi fikk ikke bekreftet at forespørselen kom fram. Opplysningene dine er beholdt. Sjekk om du har fått svar, eller ring oss hvis du er i tvil.");
      submitBtn.disabled = false;
      submitBtn.textContent = "Send forespørsel på nytt";
    } finally {
      sending = false;
      backBtn.disabled = false;
    }
  });
})();
