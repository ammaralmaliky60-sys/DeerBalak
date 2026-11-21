
    "use strict";

    const DB_NAME = "DeerBalakDB";
    const DB_STORE = "records";
    const MAX_ITEMS = 250;
    const MAX_UNIT_PRICE = 1_000_000_000;
    const MAX_QUANTITY = 1_000;
    const byId = id => document.getElementById(id);

    const numberFormat = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 0,
      useGrouping: true
    });

    const quantityFormat = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 3
    });

    const money = amount => `${numberFormat.format(amount)} د.ع`;

    let state = { budget: 0, items: [], history: [] };
    let database = null;
    let busy = false;
    let flashTimer;

    function latinDigits(value) {
      return String(value)
        .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660))
        .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0));
    }

    function digitsOnly(value) {
      return latinDigits(value).replace(/[^0-9]/g, "");
    }

    function parseMoney(value) {
      const cleaned = latinDigits(value).replace(/[,٬\s]/g, "");
      if (!/^\d+$/.test(cleaned)) return NaN;
      return Number(cleaned);
    }

    function formatInput(input) {
      const oldValue = input.value;
      const oldCursor = input.selectionStart ?? oldValue.length;
      const countBefore = digitsOnly(oldValue.slice(0, oldCursor)).length;
      if (!/^[0-9٠-٩۰-۹,٬\s]*$/.test(oldValue)) {
        input.setCustomValidity("اكتب مبلغاً صحيحاً بالدينار دون إشارة أو فاصلة عشرية.");
        input.reportValidity();
        return;
      }
      input.setCustomValidity("");
      const digits = digitsOnly(oldValue).replace(/^0+(?=\d)/, "");
      const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

      input.value = formatted;

      let newCursor = 0;
      let seen = 0;

      while (newCursor < formatted.length && seen < countBefore) {
        if (/\d/.test(formatted[newCursor])) seen++;
        newCursor++;
      }

      input.setSelectionRange(newCursor, newCursor);
    }

    for (const id of ["budget-input", "item-price"]) {
      byId(id).addEventListener("input", e => formatInput(e.target));
    }

    function openDatabase() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) {
          return reject(new Error("IndexedDB غير متاح"));
        }

        const request = indexedDB.open(DB_NAME, 1);

        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(DB_STORE)) {
            request.result.createObjectStore(DB_STORE, {
              keyPath: "id"
            });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () =>
          reject(new Error("أغلق النسخ الأخرى من التطبيق ثم حاول مجدداً"));
      });
    }

    function readState() {
      return new Promise((resolve, reject) => {
        const request = database
          .transaction(DB_STORE, "readonly")
          .objectStore(DB_STORE)
          .get("main");

        request.onsuccess = () => resolve(request.result?.data ?? null);
        request.onerror = () => reject(request.error);
      });
    }

    function writeState(next) {
      return new Promise((resolve, reject) => {
        const tx = database.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put({ id: "main", data: next });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    }

    function lineTotal(item) {
      return Math.round(item.price * item.quantityMilli / 1000);
    }

    function spentTotal(items = state.items) {
      return items.reduce((sum, item) => sum + lineTotal(item), 0);
    }

    function normName(name) {
      return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("ar");
    }

    function newId() {
      return crypto.randomUUID?.() ??
        `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    function parseItem(name, price, quantity) {
      const cleanedName = String(name).trim().replace(/\s+/g, " ");
      const unitPrice = parseMoney(price);
      const quantityText = latinDigits(quantity).trim();

      if (!cleanedName || cleanedName.length > 100) {
        throw new Error("أدخل اسم مادة صحيحاً.");
      }

      if (!Number.isSafeInteger(unitPrice) ||
          unitPrice < 0 || unitPrice > MAX_UNIT_PRICE) {
        throw new Error("أدخل سعراً صحيحاً بالدينار.");
      }

      if (!/^\d+(?:\.\d{1,3})?$/.test(quantityText)) {
        throw new Error("الكمية يجب أن تكون مثل 1 أو 1.5 أو 0.250.");
      }

      const [whole, decimal = ""] = quantityText.split(".");
      const quantityMilli =
        Number(whole) * 1000 + Number(decimal.padEnd(3, "0"));

      if (!Number.isSafeInteger(quantityMilli) ||
          quantityMilli < 1 || quantityMilli > MAX_QUANTITY * 1000) {
        throw new Error("الكمية يجب أن تكون بين 0.001 و1000.");
      }

      return { name: cleanedName, price: unitPrice, quantityMilli };
    }

    function button(text, css, onClick) {
      const result = document.createElement("button");
      result.type = "button";
      result.className = `btn ${css}`;
      result.textContent = text;
      result.addEventListener("click", onClick);
      return result;
    }

    function flash(message) {
      const notice = byId("flash");
      clearTimeout(flashTimer);
      notice.textContent = message;
      flashTimer = setTimeout(() => { notice.textContent = ""; }, 4500);
    }

    async function commit(next, { warn = true } = {}) {
      if (busy || !database) return false;

      busy = true;

      try {
        await writeState(next);
        state = next;
        render();
        if (warn && state.budget > 0 && spentTotal() > state.budget) warning();
        return true;
      } catch (error) {
        console.error(error);
        alert("تعذر حفظ البيانات. لم نطبّق التغيير حتى لا تضيع المعلومات.");
        return false;
      } finally {
        busy = false;
      }
    }

    function formatBudgetPercent(percent) {
      const rounded = Math.round(percent);
      if (rounded === 0 && percent > 0) return "أقل من 1%";
      if ((rounded === 80 || rounded === 100) && percent < rounded) {
        return `أقل من ${rounded}%`;
      }
      if (rounded === 100 && percent > 100) return "أكثر من 100%";
      return `${numberFormat.format(rounded)}%`;
    }

    function renderBudget() {
      const spent = spentTotal();
      const remaining = state.budget - spent;
      const percent = state.budget ? spent * 100 / state.budget : 0;
      const progressValue = Math.min(100, percent);

      byId("total-budget").textContent = numberFormat.format(state.budget);
      byId("total-spent").textContent = numberFormat.format(spent);
      const amount = byId("remaining");
      amount.textContent = numberFormat.format(remaining);
      amount.classList.toggle("long-amount", amount.textContent.length > 9);
      byId("budget-percent").textContent = formatBudgetPercent(percent);

      byId("budget-progress").style.width = `${progressValue}%`;

      const over = state.budget > 0 && spent > state.budget;

      document.body.classList.toggle("over-budget", over);
      document.body.classList.toggle("near-budget", !over && percent >= 80);
      const progress = document.querySelector('[role="progressbar"]');
      progress.setAttribute("aria-valuenow", String(progressValue));
      progress.setAttribute("aria-valuetext", `المصروف ${money(spent)} من ${money(state.budget)}`);

      byId("budget-status").textContent =
        state.budget === 0
          ? "حدّد ميزانيتك للبدء"
          : over
            ? `تجاوزت الميزانية بمقدار ${money(spent - state.budget)}`
            : remaining === 0 ? "استهلكت الميزانية كاملة."
            : percent >= 80 ? `اقتربت من حد الميزانية؛ المتبقي ${money(remaining)}`
            : "أنت ضمن الميزانية المحددة";
    }

    function renderCart() {
      const list = byId("cart-list");
      list.replaceChildren();

      byId("cart-count").textContent = state.items.length;
      byId("cart-empty").hidden = state.items.length > 0;
      byId("finish-round").disabled = state.items.length === 0;

      for (const item of state.items) {
        const li = document.createElement("li");
        li.className = "item-card";

        const copy = document.createElement("div");
        copy.className = "item-copy";
        const name = document.createElement("strong");
        name.dir = "auto";
        name.textContent = item.name;

        const meta = document.createElement("p");
        meta.textContent =
          `${money(item.price)} × ` +
          quantityFormat.format(item.quantityMilli / 1000);

        const total = document.createElement("bdi");
        total.className = "item-total";
        total.textContent = money(lineTotal(item));
        copy.append(name, meta, total);

        const actions = document.createElement("div");
        actions.className = "item-actions";

        const edit = button("تعديل", "btn-secondary", () => editItem(item.id));
        edit.setAttribute("aria-label", `تعديل ${item.name}`);
        const remove = button("حذف", "btn-danger", () => deleteItem(item.id));
        remove.setAttribute("aria-label", `حذف ${item.name}`);
        actions.append(edit, remove);

        li.append(copy, actions);
        list.append(li);
      }
    }

    function renderHistory() {
      const list = byId("history-list");
      list.replaceChildren();
      byId("history-empty").hidden = state.history.length > 0;

      for (const round of state.history) {
        const details = document.createElement("details");
        const heading = document.createElement("summary");
        const date = new Date(round.closedAt);

        heading.textContent =
          `${Number.isNaN(date.getTime())
            ? "جولة سابقة"
            : date.toLocaleString("ar-IQ")} — ${money(round.spent)}`;

        const meta = document.createElement("p");
        meta.className = "history-meta";
        meta.textContent =
          `الميزانية: ${money(round.budget)} — ` +
          `عدد المواد: ${round.items.length}`;

        const ul = document.createElement("ul");
        ul.className = "history-items";

        for (const item of round.items) {
          const li = document.createElement("li");
          li.textContent =
            `${item.name} ` +
            `(${quantityFormat.format(item.quantityMilli / 1000)}) — ` +
            money(lineTotal(item));
          ul.append(li);
        }

        details.append(heading, meta, ul);
        list.append(details);
      }
    }

    function render() {
      renderBudget();
      renderCart();
      renderHistory();
    }

    function warning() {
      const diff = spentTotal() - state.budget;
      if (state.budget <= 0 || diff <= 0) return;

      const message =
        `تجاوزت ميزانيتك بمقدار ${money(diff)}. ` +
        "يمكنك الاستمرار بالتسوق، لكن انتبه إلى مصروفك.";

      byId("warning-message").textContent = message;

      const dialog = byId("warning-dialog");

      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else {
        alert(message);
      }

      navigator.vibrate?.([160, 80, 160]);
    }

    byId("budget-form").addEventListener("submit", async event => {
      event.preventDefault();

      const budget = parseMoney(byId("budget-input").value);

      if (!Number.isSafeInteger(budget) ||
          budget <= 0 || budget > 1000000000000) {
        return alert("أدخل ميزانية صحيحة بالدينار العراقي.");
      }

      if (await commit({ ...state, budget })) {
        byId("budget-input").value = numberFormat.format(budget);
        flash("تم حفظ الميزانية بنجاح");
      }
    });

    byId("item-form").addEventListener("submit", async event => {
      event.preventDefault();
      if (busy) return;

      if (state.budget <= 0) {
        return alert("حدّد الميزانية أولاً.");
      }

      try {
        const item = parseItem(
          byId("item-name").value,
          byId("item-price").value,
          byId("item-quantity").value
        );

        if (state.items.some(
          x => normName(x.name) === normName(item.name)
        )) {
          return alert(
            "هذه المادة موجودة مسبقاً. استخدم تعديل لتغيير الكمية."
          );
        }

        if (state.items.length >= MAX_ITEMS) {
          return alert("وصلت إلى الحد الأقصى لمواد الجولة.");
        }

        item.id = newId();

        if (await commit({
          ...state,
          items: [...state.items, item]
        })) {
          byId("item-form").reset();
          flash("تمت إضافة المادة وحفظها");


        }
      } catch (error) {
        alert(error.message);
      }
    });

    let editingId = null;
    function editItem(id) {
      if (busy) return;
      const item = state.items.find(x => x.id === id);
      if (!item) return;
      editingId = id;
      byId("edit-name").value = item.name;
      byId("edit-price").value = numberFormat.format(item.price);
      byId("edit-quantity").value = item.quantityMilli / 1000;
      byId("edit-error").textContent = "";
      byId("edit-dialog").showModal();
    }
    byId("cancel-edit").addEventListener("click", () => byId("edit-dialog").close());
    byId("edit-form").addEventListener("submit", async event => {
      event.preventDefault();
      if (busy) return;
      try {
        const edited = { ...parseItem(byId("edit-name").value, byId("edit-price").value, byId("edit-quantity").value), id: editingId };
        if (state.items.some(x => x.id !== editingId && normName(x.name) === normName(edited.name))) throw new Error("توجد مادة أخرى بهذا الاسم.");
        if (await commit({ ...state, items: state.items.map(x => x.id === editingId ? edited : x) }, { warn: false })) {
          byId("edit-dialog").close();
          flash("تم حفظ التعديل");
          warning();
        }
      } catch (error) { byId("edit-error").textContent = error.message; }
    });

    async function deleteItem(id) {
      if (!confirm("هل تريد حذف هذه المادة؟")) return;

      if (await commit({
        ...state,
        items: state.items.filter(x => x.id !== id)
      }, { warn: false })) {
        flash("تم حذف المادة");
      }
    }

    byId("finish-round").addEventListener("click", async () => {
      if (!state.items.length || busy ||
          !confirm("هل تريد إنهاء الجولة وحفظها في السجل؟")) {
        return;
      }

      const round = {
        id: newId(),
        closedAt: new Date().toISOString(),
        budget: state.budget,
        spent: spentTotal(),
        items: state.items.map(x => ({ ...x }))
      };

      if (await commit({
        ...state,
        budget: 0,
        items: [],
        history: [round, ...state.history]
      })) {
        byId("budget-input").value = "";
        flash("تم حفظ الجولة في السجل");
      }
    });

    byId("close-warning").addEventListener("click", () => {
      byId("warning-dialog").close();
    });

    function validMoney(n, maximum = 1_000_000_000_000) {
      return Number.isSafeInteger(n) &&
        n >= 0 && n <= maximum;
    }

    function validItem(x) {
      return x &&
        typeof x.id === "string" &&
        x.id.length < 120 &&
        typeof x.name === "string" &&
        x.name.trim().length > 0 &&
        x.name.length <= 100 &&
        Number.isSafeInteger(x.price) &&
        x.price >= 0 &&
        x.price <= MAX_UNIT_PRICE &&
        Number.isSafeInteger(x.quantityMilli) &&
        x.quantityMilli >= 1 &&
        x.quantityMilli <= MAX_QUANTITY * 1000;
    }

    function validateBackup(raw) {
      const x = raw?.data ?? raw;

      if (!x ||
          !validMoney(x.budget) ||
          !Array.isArray(x.items) ||
          !Array.isArray(x.history) ||
          x.items.length > MAX_ITEMS ||
          !x.items.every(validItem)) {
        throw new Error("ملف النسخة الاحتياطية غير صالح.");
      }

      for (const round of x.history) {
        if (!round ||
            !validMoney(round.budget) ||
            !validMoney(round.spent, MAX_ITEMS * MAX_UNIT_PRICE * MAX_QUANTITY) ||
            typeof round.closedAt !== "string" ||
            !Array.isArray(round.items) ||
            round.items.length > MAX_ITEMS ||
            !round.items.every(validItem)) {
          throw new Error("سجل الجولات في الملف غير صالح.");
        }
      }

      return {
        budget: x.budget,
        items: x.items,
        history: x.history
      };
    }

    byId("export-data").addEventListener("click", () => {
      if (!database) return;

      const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        data: state
      };

      const blob = new Blob(
        [JSON.stringify(payload, null, 2)],
        { type: "application/json" }
      );

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download =
        `deer-balak-backup-${new Date().toISOString().slice(0,10)}.json`;

      document.body.append(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    byId("import-data").addEventListener("change", async event => {
      const file = event.target.files?.[0];
      if (!file) return;

      try {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error("الملف كبير جداً.");
        }

        const imported = validateBackup(
          JSON.parse(await file.text())
        );

        if (!confirm(
          `ستُستبدل السلة والميزانية والسجل الحالي بالكامل. النسخة المختارة تحتوي على ${imported.items.length} مادة و${imported.history.length} جولة. نزّل نسخة من بياناتك الحالية أولاً إذا أردت الاحتفاظ بها. هل تريد الاستبدال؟`
        )) {
          return;
        }

        if (await commit(imported)) {
          byId("budget-input").value = imported.budget
            ? numberFormat.format(imported.budget)
            : "";

          flash("تم استيراد النسخة الاحتياطية");
        }
      } catch (error) {
        alert(error.message || "تعذر قراءة الملف.");
      } finally {
        event.target.value = "";
      }
    });

    async function start() {
      const links = document.querySelectorAll(".section-nav a, .backup-link");
      function updateNavigation() {
        const section = location.hash || "#round";
        for (const link of links) {
          if (link.hash === section) {
            link.setAttribute("aria-current", "location");
          } else {
            link.removeAttribute("aria-current");
          }
        }
      }
      window.addEventListener("hashchange", updateNavigation);
      updateNavigation();

      const controls = [
        byId("budget-form").querySelector("button"),
        byId("item-form").querySelector("button"),
        byId("finish-round"),
        byId("export-data"),
        byId("import-data")
      ];

      controls.forEach(c => c.disabled = true);

      try {
        database = await openDatabase();
        const saved = await readState();

        if (saved) {
          state = validateBackup(saved);
        }

        byId("budget-input").value = state.budget
          ? numberFormat.format(state.budget)
          : "";

        render();

        controls.forEach(c => c.disabled = false);
        byId("finish-round").disabled = state.items.length === 0;

      } catch (error) {
        console.error(error);

        byId("budget-status").textContent =
          "تعذر قراءة البيانات المحفوظة. تأكد من السماح بالتخزين لهذا الموقع، ثم أعد تحميل الصفحة. احتفظ ببيانات المتصفح الحالية.";

        flash("تعذر تشغيل التخزين. لن نسمح بإدخال بيانات قد تضيع.");
      }
    }

    start();
  
