(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const rows = byId("group-rows");
  const template = byId("group-template");
  const message = byId("form-message");
  const restoreButton = byId("load-example");
  const copyButton = byId("copy-results");
  const pasteDialog = byId("paste-dialog");
  const pasteText = byId("paste-text");
  const pasteError = byId("paste-error");
  const confidenceInput = byId("confidence");
  const observedHeading = byId("observed-heading");
  const boundHeading = byId("bound-heading");
  const form = byId("batch-form");
  const keyboardGuide = byId("keyboard-guide");
  const navigationHint = keyboardGuide.textContent;
  const stepButtons = document.querySelectorAll("[data-confidence-step]");
  const stepper = document.createElement("input");
  stepper.type = "number";
  stepper.step = "10";
  let confidence = null;
  const labels = {name: "组名", total: "试验总数", successes: "成功次数"};
  const examples = [
    {name: "试验 A", total: 50, successes: 49},
    {name: "试验 B", total: 80, successes: 72},
    {name: "试验 C", total: 120, successes: 96},
  ];
  let groups = new Map();
  let serial = 0;
  let showingExamples = false;
  let previousWorksheet = null;

  function suggestedName(index) {
    let letters = "";
    while (index > 0) {
      index--;
      letters = String.fromCharCode(65 + index % 26) + letters;
      index = Math.floor(index / 26);
    }
    return "试验 " + letters;
  }

  function countValue(value) {
    const number = Number(value);
    return /^\d+(?:\.0+)?$/.test(value) && Number.isSafeInteger(number) ? number : null;
  }

  function formatPercent(ratio, exactEndpoint) {
    const percent = ratio * 100;
    const rounded = percent.toFixed(4);
    if (exactEndpoint || (rounded !== "0.0000" && rounded !== "100.0000")) return rounded + "%";

    // An interior probability can round to an endpoint even in floating-point arithmetic.
    const detailed = percent.toFixed(7);
    if (detailed === "0.0000000") return "<0.0000001%";
    if (detailed === "100.0000000") return ">99.9999999%";
    return detailed + "%";
  }

  function parsePercent(raw) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null;
    const percent = Number(raw);
    return percent / 100 > 0 && percent < 100 ? percent : null;
  }

  function readConfidence() {
    confidence = parsePercent(confidenceInput.value.trim());
    byId("bound-confidence").textContent = confidence === null ? "" : "（" + confidence + "% 置信度）";
    confidenceInput.setAttribute("aria-invalid", String(confidence === null));
    byId("confidence-error").textContent = confidence === null ? "请输入大于 0 且小于 100 的置信度（%）。" : "";
    for (const button of stepButtons) {
      button.disabled = nextConfidence(Number(button.dataset.confidenceStep)) === null;
    }
  }

  function nextConfidence(delta) {
    if (!confidenceInput.value) return Number(confidenceInput.defaultValue);
    // Anchor native decimal stepping to the typed value, so 85.5 steps to 95.5.
    stepper.defaultValue = confidenceInput.value;
    stepper.value = confidenceInput.value;
    if (delta > 0) stepper.stepUp();
    else stepper.stepDown();
    return parsePercent(stepper.value);
  }

  function stepConfidence(delta) {
    const next = nextConfidence(delta);
    if (next === null) return;
    confidenceInput.value = String(next);
    confidenceInput.dispatchEvent(new Event("input", {bubbles: true}));
  }

  function evaluate(values) {
    const total = countValue(values.total), successes = countValue(values.successes);
    const errors = {};
    if (values.total === "") errors.total = "请填写试验总数。";
    else if (total === null || total < 1) errors.total = "试验总数须为正整数。";
    if (values.successes === "") errors.successes = "请填写成功次数。";
    else if (successes === null) errors.successes = "成功次数须为非负整数。";
    else if (total > 0 && successes > total) errors.successes = "成功次数不能超过试验总数。";
    let bound = null;
    if (confidence !== null && !Object.keys(errors).length) {
      try {
        const value = BinomialReliability.lowerBound(confidence / 100, successes, total);
        if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError();
        bound = value;
      } catch {
        errors.total = "这组参数超出公式的数值计算范围。";
      }
    }
    return {total, successes, bound, errors};
  }

  function updateGroup(group, checkAll = false) {
    const {fields, row, errorNotes} = group;
    const values = Object.fromEntries(Object.entries(fields).map(([key, field]) =>
      [key, field.validity.badInput ? null : field.value.trim()]));
    const {total, successes, bound, errors} = evaluate(values);
    const name = values.name || group.defaultName;
    group.name = name;
    const observedOutput = row.querySelector(".observed-output");
    const boundOutput = row.querySelector(".bound-output");
    const validCounts = total > 0 && successes !== null && successes <= total;
    observedOutput.value = validCounts ? formatPercent(successes / total, successes === 0 || successes === total) : "—";
    boundOutput.value = bound === null ? "—" : formatPercent(bound, successes === 0);
    observedOutput.parentElement.dataset.label = observedHeading.textContent;
    boundOutput.parentElement.dataset.label = boundHeading.textContent;
    observedOutput.setAttribute("aria-label", name + "的" + observedHeading.textContent);
    boundOutput.setAttribute("aria-label", name + "的" + boundHeading.textContent);
    for (const [key, field] of Object.entries(fields)) {
      if (errorNotes[key]) {
        if (checkAll) group.checkedFields.add(key);
        const error = group.checkedFields.has(key) && errors[key];
        errorNotes[key].textContent = error || "";
        field.setAttribute("aria-invalid", String(Boolean(error)));
      }
      field.setAttribute("aria-label", key === "name" ? group.defaultName + " 的组名" : name + " 的" + labels[key]);
    }
    const remove = row.querySelector("[data-remove]");
    remove.setAttribute("aria-label", "删除" + name);
    remove.title = "删除" + name;
    return bound !== null;
  }

  function addGroup(values, destination = rows) {
    serial++;
    const id = "group-" + serial, defaultName = suggestedName(serial);
    const row = template.content.querySelector(".edit-row").cloneNode(true);
    row.dataset.id = id;
    const fields = {};
    const errorNotes = {};
    for (const field of row.querySelectorAll("[data-field]")) {
      const key = field.dataset.field;
      fields[key] = field;
      field.id = id + "-" + key;
      field.value = values[key] ?? "";
      if (key === "name") field.placeholder = defaultName;
      else {
        const note = field.parentElement.querySelector(".row-error");
        note.id = field.id + "-error";
        errorNotes[key] = note;
        field.setAttribute("aria-describedby", note.id);
      }
    }
    const group = {row, fields, defaultName, errorNotes, checkedFields: new Set()};
    groups.set(id, group);
    updateGroup(group, false);
    destination.append(row);
    return group;
  }

  function updateWorksheetActions() {
    byId("group-count").textContent = groups.size + (showingExamples ? " 组示例" : " 组");
    byId("add-group-label").textContent = showingExamples ? "开始录入" : "添加分组";
    byId("add-group").classList.toggle("primary", showingExamples);
    copyButton.textContent = showingExamples ? "复制示例结果" : "复制结果";
    copyButton.classList.toggle("primary", !showingExamples);
    copyButton.disabled = !groups.size;
    restoreButton.textContent = previousWorksheet ? "撤销恢复示例" : "恢复示例";
    restoreButton.disabled = !previousWorksheet && showingExamples && groups.size === examples.length &&
      confidenceInput.value === confidenceInput.defaultValue;
  }

  function updateGroupList() {
    updateWorksheetActions();
    const empty = rows.querySelector(".editor-empty");
    if (!groups.size && !empty) {
      const placeholder = document.createElement("tr");
      placeholder.className = "editor-empty";
      const cell = placeholder.insertCell();
      cell.colSpan = 6;
      cell.textContent = "添加分组或粘贴数据，开始计算。";
      rows.append(placeholder);
    } else if (groups.size && empty) {
      empty.remove();
    }
  }

  function groupsChanged() {
    showingExamples = false;
    previousWorksheet = null;
    updateGroupList();
  }

  function clearRows(keepRow) {
    for (const [id, group] of groups) {
      if (group.row === keepRow) continue;
      group.row.remove();
      groups.delete(id);
    }
    if (!keepRow) serial = 0;
  }

  function loadExamples() {
    showingExamples = true;
    confidenceInput.value = confidenceInput.defaultValue;
    readConfidence();
    rows.replaceChildren();
    groups = new Map();
    serial = 0;
    for (const example of examples) addGroup(example);
    updateGroupList();
  }

  confidenceInput.addEventListener("input", () => {
    if (!showingExamples) previousWorksheet = null;
    updateWorksheetActions();
    readConfidence();
    for (const group of groups.values()) updateGroup(group);
    message.textContent = "";
  });

  for (const button of stepButtons) {
    button.addEventListener("click", () => stepConfidence(Number(button.dataset.confidenceStep)));
  }
  let confidenceColumn = "name";

  function adjacentField(field, key) {
    if (field === confidenceInput) {
      return key === "ArrowDown" ? rows.querySelector(`[data-field="${confidenceColumn}"]`) : null;
    }
    const cell = field.closest("td");
    if (key === "ArrowLeft") return cell.previousElementSibling?.querySelector("[data-field]");
    if (key === "ArrowRight") return cell.nextElementSibling?.querySelector("[data-field]");

    const row = cell.parentElement;
    const nextRow = key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
    if (nextRow) return nextRow.querySelector(`[data-field="${field.dataset.field}"]`);
    if (key === "ArrowUp") {
      confidenceColumn = field.dataset.field;
      return confidenceInput;
    }
    return null;
  }

  function endFieldEdit(field) {
    delete field.dataset.editing;
    keyboardGuide.textContent = navigationHint;
  }

  form.addEventListener("focusout", event => {
    if (event.target.hasAttribute("data-editing")) endFieldEdit(event.target);
    if (event.target === confidenceInput) confidenceColumn = "name";
  });

  form.addEventListener("keydown", event => {
    const field = event.target;
    if (!field.matches("#confidence, input[data-field]") || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    if (field.hasAttribute("data-editing")) {
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        if (!event.repeat) {
          endFieldEdit(field);
          field.select();
        }
      } else if (field === confidenceInput && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        stepConfidence(event.key === "ArrowUp" ? 10 : -10);
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      field.dataset.editing = "";
      keyboardGuide.textContent = "正在编辑当前内容，按 Enter 或 Esc 返回方向键导航。";
      if (field.type === "text") field.setSelectionRange(field.value.length, field.value.length);
    } else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const next = adjacentField(field, event.key);
      if (next) {
        next.focus();
        next.select();
      }
    }
  });

  rows.addEventListener("input", event => {
    const row = event.target.closest(".edit-row");
    if (!row || !event.target.matches("[data-field]")) return;
    message.textContent = "";
    if (showingExamples) {
      clearRows(row);
      groupsChanged();
      message.textContent = "已将当前行作为第一组试验数据。";
    }
    const group = groups.get(row.dataset.id);
    const field = event.target;
    if (field.value === "" && !field.validity.badInput) group.checkedFields.delete(field.dataset.field);
    updateGroup(group);
  });

  // Showing an error can move the button underneath a pressed pointer before it receives a click.
  let pointerDown = false;
  let pendingBlurGroup = null;
  document.addEventListener("pointerdown", () => { pointerDown = true; }, true);
  function finishPointer() {
    pointerDown = false;
    const group = pendingBlurGroup;
    pendingBlurGroup = null;
    if (group) setTimeout(() => { if (group.row.isConnected) updateGroup(group); }, 0);
  }
  document.addEventListener("pointerup", finishPointer, true);
  document.addEventListener("pointercancel", finishPointer, true);
  window.addEventListener("blur", finishPointer);

  rows.addEventListener("focusout", event => {
    const field = event.target;
    const key = field.dataset.field;
    if (key !== "total" && key !== "successes") return;
    const group = groups.get(field.closest(".edit-row").dataset.id);
    if (!group || (field.value === "" && !field.validity.badInput)) return;
    group.checkedFields.add(key);
    // A change to the total can invalidate an existing success count.
    if (key === "total" && group.fields.successes.value !== "") group.checkedFields.add("successes");
    if (pointerDown) pendingBlurGroup = group;
    else updateGroup(group);
  });

  byId("add-group").addEventListener("click", () => {
    if (showingExamples) clearRows();
    const group = addGroup({});
    groupsChanged();
    message.textContent = "";
    group.fields.total.focus();
  });

  rows.addEventListener("click", event => {
    const remove = event.target.closest("[data-remove]");
    if (!remove) return;
    const row = remove.closest(".edit-row");
    const next = row.nextElementSibling || row.previousElementSibling;
    const name = groups.get(row.dataset.id).name;
    groups.delete(row.dataset.id);
    row.remove();
    if (showingExamples && !groups.size) {
      showingExamples = false;
      serial = 0;
    }
    updateGroupList();
    message.textContent = "已删除" + name + "。";
    (next?.querySelector("[data-remove]") || byId("add-group")).focus();
  });

  function checkWorksheet() {
    readConfidence();
    let invalid = 0;
    for (const group of groups.values()) {
      if (!updateGroup(group, true)) invalid++;
    }
    if (confidence === null) {
      message.textContent = "";
      confidenceInput.focus();
    } else if (!groups.size) {
      message.textContent = "请先添加一组试验。";
      byId("add-group").focus();
    } else if (invalid) {
      message.textContent = "已检查 " + groups.size + " 组，其中 " + invalid + " 组需要修改。";
      rows.querySelector('[aria-invalid="true"]')?.focus();
    } else {
      return true;
    }
    return false;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (checkWorksheet()) {
      message.textContent = "已检查 " + groups.size + " 组，输入均有效。";
    }
  });

  function spreadsheetName(name) {
    // Keep a group name that resembles a spreadsheet formula as plain text.
    const value = /^\s*[=+@-]/.test(name) ? "'" + name : name;
    return /["\t\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
  }

  copyButton.addEventListener("click", async () => {
    if (!checkWorksheet()) return;
    const records = [
      ["组名", "试验总数", "成功次数", "置信度", observedHeading.textContent, boundHeading.textContent]
    ];
    for (const {name, fields, row} of groups.values()) {
      records.push([
        spreadsheetName(name), fields.total.value, fields.successes.value, confidence + "%",
        row.querySelector(".observed-output").value, row.querySelector(".bound-output").value
      ]);
    }
    const result = records.map(record => record.join("\t")).join("\n");
    const copied = "已复制 " + groups.size + (showingExamples ? " 组示例结果" : " 组结果");
    try {
      await navigator.clipboard.writeText(result);
      message.textContent = copied + "，可粘贴到 Excel。";
    } catch {
      const copyText = byId("copy-text");
      copyText.value = result;
      byId("copy-dialog").showModal();
      copyText.focus();
      copyText.select();
    }
  });

  byId("copy-close").addEventListener("click", () => byId("copy-dialog").close());

  restoreButton.addEventListener("click", () => {
    if (previousWorksheet) {
      ({groups, serial, showingExamples} = previousWorksheet);
      confidenceInput.value = previousWorksheet.confidenceValue;
      previousWorksheet = null;
      readConfidence();
      rows.replaceChildren();
      const fragment = document.createDocumentFragment();
      for (const group of groups.values()) {
        updateGroup(group);
        fragment.append(group.row);
      }
      rows.append(fragment);
      updateGroupList();
      message.textContent = "已撤销，回到原来的 " + groups.size + " 组数据。";
      return;
    }

    previousWorksheet = {groups, serial, showingExamples, confidenceValue: confidenceInput.value};
    loadExamples();
    message.textContent = "原有 " + previousWorksheet.groups.size + " 组数据已替换为 3 组示例，置信度为 " + confidenceInput.value + "%。";
  });

  // Each input line is one group. Preserve empty spreadsheet cells and quoted group names.
  function splitCells(line) {
    const separator = line.includes("\t") ? /\t/ : /[,，;；、]/;
    if (!separator.test(line)) return line.trim().split(/\s+/);
    const cells = [];
    let cell = "", quoted = false, closedQuote = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (quoted) {
        if (char !== '"') cell += char;
        else if (line[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else if (separator.test(char)) {
        cells.push(cell.trim());
        cell = "";
        closedQuote = false;
      } else if (char === '"' && !cell.trim() && !closedQuote) {
        cell = "";
        quoted = true;
      } else if (closedQuote && char.trim()) {
        throw new Error("组名引号后需要列分隔符。");
      } else {
        cell += char;
      }
    }
    if (quoted) throw new Error("组名的引号未闭合。");
    cells.push(cell.trim());
    return cells;
  }

  function headerLayout(cells) {
    const headers = cells.map(cell => cell.toLowerCase().replace(/[\s_%％()（）]/g, ""));
    const hasName = /^(组名|名称|组别|分组|分组名称|试验分组|试验名称|试验组|name|group)$/.test(headers[0]);
    if (hasName) headers.shift();
    const hasConfidence = /^(置信度|置信水平|confidence|γ)$/.test(headers[headers.length - 1]);
    if (hasConfidence) headers.pop();
    if (headers.length !== 2 || !/^(总数|总次数|试验总数|试验次数|样本量|total|n)$/.test(headers[0]) ||
        !/^(成功数|成功次数|successes|s)$/.test(headers[1])) return null;
    return {hasName, hasConfidence};
  }

  function inferLayout(cells) {
    if (cells.length === 2) return {hasName: false, hasConfidence: false};
    if (cells.length === 4) return {hasName: true, hasConfidence: true};
    if (cells.length !== 3) throw new Error("每行需要试验总数和成功次数，可在首列加组名。");
    if (cells[0] && Number.isFinite(Number(cells[0]))) {
      if (/[%％]$/.test(cells[2])) return {hasName: false, hasConfidence: true};
      throw new Error("三个数字的列含义不明确。请加表头，例如“组名,试验总数,成功次数”或“试验总数,成功次数,置信水平”。");
    }
    return {hasName: true, hasConfidence: false};
  }

  function parsePasted(text) {
    const imported = [];
    let layout = null;
    const lines = text.split(/\r\n|\r|\n/);
    for (const [index, line] of lines.entries()) {
      if (!line.trim()) continue;
      try {
        const cells = splitCells(line);
        if (!layout && !imported.length) {
          layout = headerLayout(cells);
          if (layout) continue;
        }
        const {hasName, hasConfidence} = layout || inferLayout(cells);
        if (cells.length !== 2 + Number(hasName) + Number(hasConfidence)) throw new Error("列数与表头不一致。");
        const name = hasName ? cells.shift() : "";
        if (hasConfidence) {
          const level = parsePercent(cells.pop().replace(/[%％]$/, "").trim());
          if (confidence === null) throw new Error("请先填写本批次的置信度。");
          if (level !== confidence) throw new Error("该行置信度须与本批次的 " + confidence + "% 一致。");
        }
        const [total, successes] = cells;
        const result = evaluate({total, successes});
        if (Object.keys(result.errors).length) throw new Error(Object.values(result.errors).join(" "));
        imported.push({name, total: result.total, successes: result.successes});
      } catch (error) {
        throw new Error("第 " + (index + 1) + " 行：" + error.message);
      }
    }
    if (!imported.length) throw new Error("请粘贴至少一行试验数据。");
    return imported;
  }

  function shouldAppendImport() {
    if (showingExamples || groups.size === 0) return false;
    if (groups.size > 1) return true;
    const [group] = groups.values();
    return Object.values(group.fields).some(field => field.value !== "" || field.validity.badInput);
  }

  byId("paste-open").addEventListener("click", () => {
    pasteError.textContent = "";
    byId("paste-apply").textContent = showingExamples ? "替换示例并导入" : shouldAppendImport() ? "追加分组" : "导入分组";
    pasteDialog.showModal();
    pasteText.focus();
  });
  pasteText.addEventListener("input", () => { pasteError.textContent = ""; });
  byId("paste-cancel").addEventListener("click", () => pasteDialog.close());
  byId("paste-apply").addEventListener("click", event => {
    event.preventDefault();
    let imported;
    try {
      imported = parsePasted(pasteText.value);
    } catch (error) {
      pasteError.textContent = error.message;
      pasteText.focus();
      return;
    }
    const replaceExamples = showingExamples;
    const append = shouldAppendImport();
    if (!append) clearRows();
    const fragment = document.createDocumentFragment();
    for (const values of imported) addGroup(values, fragment);
    rows.append(fragment);
    groupsChanged();
    message.textContent = (replaceExamples ? "已替换示例，导入 " : append ? "已追加 " : "已导入 ") + imported.length + " 组。";
    pasteText.value = "";
    pasteDialog.close();
  });

  loadExamples();
})();
