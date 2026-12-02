(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const rows = byId("group-rows");
  const template = byId("group-template");
  const message = byId("form-message");
  const pasteDialog = byId("paste-dialog");
  const pasteText = byId("paste-text");
  const pasteError = byId("paste-error");
  const confidenceInput = byId("confidence");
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
  const groups = new Map();
  let serial = 0;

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

  function formatPercent(ratio) {
    return (ratio * 100).toFixed(2) + "%";
  }

  function parsePercent(raw) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null;
    const percent = Number(raw);
    return percent / 100 > 0 && percent < 100 ? percent : null;
  }

  function readConfidence() {
    confidence = parsePercent(confidenceInput.value.trim());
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
    if (total === null || total < 1) errors.total = "试验总数须为正整数。";
    if (successes === null) errors.successes = "成功次数须为非负整数。";
    else if (total !== null && successes > total) errors.successes = "成功次数不能超过试验总数。";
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

  function updateGroup(group, showErrors = group.showErrors) {
    group.showErrors = showErrors;
    const {fields, row} = group;
    const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value.trim()]));
    const {total, successes, bound, errors} = evaluate(values);
    const error = Object.values(errors).join(" ");
    const name = values.name || group.defaultName;
    group.name = name;
    const observedOutput = row.querySelector(".observed-output");
    const boundOutput = row.querySelector(".bound-output");
    const validCounts = total > 0 && successes !== null && successes <= total;
    observedOutput.value = validCounts ? formatPercent(successes / total) : "—";
    boundOutput.value = bound === null ? "—" : formatPercent(bound);
    observedOutput.setAttribute("aria-label", name + "的观测成功率");
    boundOutput.setAttribute("aria-label", name + "的成功概率下限");
    row.querySelector(".row-error").textContent = showErrors ? error : "";
    for (const [key, field] of Object.entries(fields)) {
      field.setAttribute("aria-invalid", String(Boolean(showErrors && errors[key])));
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
    row.querySelector(".row-error").id = id + "-error";
    const fields = {};
    for (const field of row.querySelectorAll("[data-field]")) {
      const key = field.dataset.field;
      fields[key] = field;
      field.id = id + "-" + key;
      field.value = values[key] ?? "";
      if (key === "name") field.placeholder = defaultName;
      else field.setAttribute("aria-describedby", id + "-error");
    }
    const group = {row, fields, defaultName, showErrors: false};
    groups.set(id, group);
    updateGroup(group, false);
    destination.append(row);
    return group;
  }

  function updateGroupList() {
    byId("group-count").textContent = groups.size + " 组";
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

  function loadExamples() {
    confidenceInput.value = confidenceInput.defaultValue;
    readConfidence();
    rows.replaceChildren();
    groups.clear();
    serial = 0;
    for (const example of examples) addGroup(example);
    updateGroupList();
  }

  confidenceInput.addEventListener("input", () => {
    readConfidence();
    for (const group of groups.values()) updateGroup(group);
    message.textContent = "";
  });

  for (const button of stepButtons) {
    button.addEventListener("click", () => stepConfidence(Number(button.dataset.confidenceStep)));
  }
  confidenceInput.addEventListener("keydown", event => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    stepConfidence(event.key === "ArrowUp" ? 10 : -10);
  });

  rows.addEventListener("input", event => {
    const row = event.target.closest(".edit-row");
    if (!row || !event.target.matches("[data-field]")) return;
    updateGroup(groups.get(row.dataset.id), true);
    message.textContent = "";
  });

  byId("add-group").addEventListener("click", () => {
    const group = addGroup({});
    updateGroupList();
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
    updateGroupList();
    message.textContent = "已删除" + name + "。";
    (next?.querySelector("[data-remove]") || byId("add-group")).focus();
  });

  byId("batch-form").addEventListener("submit", event => {
    event.preventDefault();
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
      message.textContent = "已计算 " + (groups.size - invalid) + " 组，另有 " + invalid + " 组需要修改。";
      rows.querySelector('[aria-invalid="true"]')?.focus();
    } else {
      message.textContent = "已计算全部 " + groups.size + " 组。";
    }
  });

  byId("load-example").addEventListener("click", () => {
    loadExamples();
    message.textContent = "已恢复三组示例。";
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

  byId("paste-open").addEventListener("click", () => {
    pasteError.textContent = "";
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
    const fragment = document.createDocumentFragment();
    for (const values of imported) addGroup(values, fragment);
    rows.append(fragment);
    updateGroupList();
    message.textContent = "已追加 " + imported.length + " 组。";
    pasteText.value = "";
    pasteDialog.close();
  });

  loadExamples();
})();
