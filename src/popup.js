// Writix Popup Panel Controller

document.addEventListener("DOMContentLoaded", () => {
  // Elements
  const extensionToggle = document.getElementById("extension-toggle");
  const statusBar = document.getElementById("status-bar");
  const statusText = document.getElementById("status-text");
  
  const toneRadios = document.querySelectorAll('input[name="tone"]');
  
  const toggleApiSettings = document.getElementById("toggle-api-settings");
  const apiSettingsContent = document.getElementById("api-settings-content");
  const arrowIcon = document.getElementById("arrow-icon");
  
  const apiProviderSelect = document.getElementById("api-provider");
  const apiKeyInput = document.getElementById("api-key");
  const toggleKeyVisibilityBtn = document.getElementById("toggle-key-visibility");
  const eyeIcon = document.getElementById("eye-icon");
  const keyLink = document.getElementById("key-link");
  
  const saveBtn = document.getElementById("save-api-settings");
  const saveFeedback = document.getElementById("save-feedback");

  // Load configuration from local storage
  chrome.storage.local.get(
    ["enabled", "tone", "apiKey", "apiProvider"],
    (result) => {
      // Toggle Switch
      const isEnabled = result.enabled !== false;
      extensionToggle.checked = isEnabled;
      updateStatusUI(isEnabled);

      // Tone Selection
      const savedTone = result.tone || "professional";
      const matchingRadio = document.querySelector(`input[name="tone"][value="${savedTone}"]`);
      if (matchingRadio) {
        matchingRadio.checked = true;
      }

      // API Provider
      const savedProvider = result.apiProvider || "gemini";
      apiProviderSelect.value = savedProvider;
      updateKeyLink(savedProvider);

      // API Key
      if (result.apiKey) {
        apiKeyInput.value = result.apiKey;
      }
    }
  );

  // 1. Toggle extension ON/OFF
  extensionToggle.addEventListener("change", (e) => {
    const isEnabled = e.target.checked;
    chrome.storage.local.set({ enabled: isEnabled }, () => {
      updateStatusUI(isEnabled);
    });
  });

  // 2. Tone selection change
  toneRadios.forEach(radio => {
    radio.addEventListener("change", (e) => {
      chrome.storage.local.set({ tone: e.target.value });
    });
  });

  // 3. Collapsible API settings
  toggleApiSettings.addEventListener("click", () => {
    const isHidden = apiSettingsContent.classList.contains("hidden");
    if (isHidden) {
      apiSettingsContent.classList.remove("hidden");
      arrowIcon.classList.add("rotate-180");
    } else {
      apiSettingsContent.classList.add("hidden");
      arrowIcon.classList.remove("rotate-180");
    }
  });

  // 4. Update helper link when provider changes
  apiProviderSelect.addEventListener("change", (e) => {
    updateKeyLink(e.target.value);
  });

  // 5. Toggle API Key password/text visibility
  toggleKeyVisibilityBtn.addEventListener("click", (e) => {
    e.preventDefault();
    if (apiKeyInput.type === "password") {
      apiKeyInput.type = "text";
      // Change eye to slashed eye (using color or icon change)
      toggleKeyVisibilityBtn.classList.add("text-primary-500");
    } else {
      apiKeyInput.type = "password";
      toggleKeyVisibilityBtn.classList.remove("text-primary-500");
    }
  });

  // 6. Save API Settings
  saveBtn.addEventListener("click", () => {
    const provider = apiProviderSelect.value;
    const apiKey = apiKeyInput.value.trim();

    chrome.storage.local.set(
      {
        apiProvider: provider,
        apiKey: apiKey
      },
      () => {
        // Show success animation
        saveFeedback.classList.remove("hidden");
        saveBtn.disabled = true;
        saveBtn.classList.add("opacity-50");
        
        setTimeout(() => {
          saveFeedback.classList.add("hidden");
          saveBtn.disabled = false;
          saveBtn.classList.remove("opacity-50");
        }, 2000);
      }
    );
  });

  // UI Helper functions
  function updateStatusUI(enabled) {
    if (enabled) {
      statusBar.className = "px-5 py-2.5 bg-emerald-50 text-emerald-700 text-xs font-medium flex items-center gap-1.5 border-b border-gray-100 transition-colors";
      statusBar.innerHTML = `
        <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
        <span id="status-text">Writix is Active</span>
      `;
    } else {
      statusBar.className = "px-5 py-2.5 bg-gray-100 text-gray-500 text-xs font-medium flex items-center gap-1.5 border-b border-gray-100 transition-colors";
      statusBar.innerHTML = `
        <span class="w-2 h-2 rounded-full bg-gray-400"></span>
        <span id="status-text">Writix is Disabled</span>
      `;
    }
  }

  function updateKeyLink(provider) {
    if (provider === "openai") {
      keyLink.innerText = "Get an OpenAI Key";
      keyLink.href = "https://platform.openai.com/api-keys";
    } else {
      keyLink.innerText = "Get a free Gemini Key";
      keyLink.href = "https://aistudio.google.com/";
    }
  }
});
