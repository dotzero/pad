(function() {
  "use strict";

  var textarea = document.getElementById("contents"),
      printarea = document.getElementById("printable_contents"),
      toast = document.getElementById("toast"),
      status = document.getElementById("save_status"),
      statusText = document.getElementById("save_status_text"),
      wordCount = document.getElementById("word_count"),
      editable = !textarea.hidden,
      savedContent = textarea.value,
      saving = null,
      retryAfter = 0,
      toastTimeout;

  function showToast(message) {
    clearTimeout(toastTimeout);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimeout = setTimeout(function() {
      toast.classList.remove("is-visible");
    }, 2000);
  }

  function setStatus(message, state) {
    statusText.textContent = message;
    status.dataset.state = state;
  }

  function updateContents() {
    var text = textarea.value.trim(),
        words = text ? text.split(/\s+/).length : 0;
    wordCount.textContent = words.toLocaleString() + (words === 1 ? " word" : " words");
    printarea.textContent = textarea.value;
    if (editable && textarea.value !== savedContent) {
      setStatus("Unsaved changes", "pending");
    } else if (editable && !saving) {
      setStatus("All changes saved", "saved");
    }
  }

  // One request at a time; only acknowledge the exact content that was saved.
  async function saveContents() {
    if (!editable) return true;
    if (saving) {
      if (!await saving) return false;
      return saveContents();
    }
    if (textarea.value === savedContent) return true;

    var snapshot = textarea.value;
    setStatus("Saving…", "pending");
    saving = (async function() {
      try {
        var response = await fetch(window.location.pathname, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ t: snapshot }),
          keepalive: new Blob([snapshot]).size < 60000
        });
        if (!response.ok) throw new Error("Save failed");
        savedContent = snapshot;
        retryAfter = 0;
        setStatus(textarea.value === savedContent ? "All changes saved" : "Unsaved changes", textarea.value === savedContent ? "saved" : "pending");
        return true;
      } catch (error) {
        retryAfter = Date.now() + 5000;
        setStatus("Couldn't save. Retrying…", "error");
        return false;
      } finally {
        saving = null;
      }
    })();
    if (!await saving) return false;
    return saveContents();
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    var previousFocus = document.activeElement,
        selectionStart = textarea.selectionStart,
        selectionEnd = textarea.selectionEnd,
        helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    try {
      if (!document.execCommand("copy")) throw new Error("Copy failed");
    } finally {
      helper.remove();
      previousFocus.focus({ preventScroll: true });
      if (previousFocus === textarea) textarea.setSelectionRange(selectionStart, selectionEnd);
    }
  }

  document.getElementById("copy_button").addEventListener("click", async function() {
    try {
      await copyText(textarea.value);
      showToast("Text copied");
    } catch (error) {
      showToast("Couldn't copy. Select and copy the text manually.");
    }
  });
  document.getElementById("copy_link_button").addEventListener("click", async function() {
    try {
      // Make the shared link useful even if it is copied immediately after typing.
      if (!await saveContents()) {
        showToast("Couldn't save your latest changes. Please try again.");
        return;
      }
      await copyText(window.location.href);
      showToast("Link copied. Ready to share.");
    } catch (error) {
      showToast("Couldn't copy. Copy the link from the address bar.");
    }
  });

  updateContents();
  if (editable) {
    textarea.addEventListener("input", updateContents);
    setInterval(function() {
      if (!saving && Date.now() >= retryAfter) saveContents();
    }, 1000);

    document.querySelectorAll(".view-option, .brand").forEach(function(link) {
      link.addEventListener("click", async function(event) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (!saving && textarea.value === savedContent) return;
        event.preventDefault();
        if (await saveContents()) window.location.assign(link.href);
        else showToast("Your changes haven't saved yet. Please try again.");
      });
    });
    window.addEventListener("beforeunload", function(event) {
      if (saving || textarea.value !== savedContent) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
  }
})();
