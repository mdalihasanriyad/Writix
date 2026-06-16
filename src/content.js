// Writix Content Script - DOM Interaction & Floating UI

let activeInputField = null;
let shadowRoot = null;
let containerDiv = null;
let floatingButton = null;
let suggestionCard = null;
let isExtensionEnabled = true;
let currentTone = "professional";
let lastCorrectedText = "";
let cachedStylesText = "";

// Initialize the extension content script
init();

function init() {
  // Pre-fetch styling for Shadow DOM to avoid latency when creating UI
  chrome.runtime.sendMessage({ type: "GET_CSS" }, (response) => {
    if (response && response.success) {
      cachedStylesText = response.css;
    }
  });

  // Check settings from storage
  chrome.storage.local.get(["enabled", "tone"], (result) => {
    isExtensionEnabled = result.enabled !== false;
    currentTone = result.tone || "professional";
    
    if (isExtensionEnabled) {
      setupEventListeners();
    }
  });

  // Listen for storage changes (e.g. toggled off from popup)
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.enabled) {
      isExtensionEnabled = changes.enabled.newValue;
      if (!isExtensionEnabled) {
        removeUI();
        removeEventListeners();
      } else {
        setupEventListeners();
      }
    }
    if (changes.tone) {
      currentTone = changes.tone.newValue;
    }
  });
}

function setupEventListeners() {
  document.addEventListener("focusin", handleFocusIn);
  document.addEventListener("click", handleDocumentClick);
  window.addEventListener("scroll", handleScroll, true);
  window.addEventListener("resize", handleResize);
  document.addEventListener("keydown", handleKeyDown);
}

function removeEventListeners() {
  document.removeEventListener("focusin", handleFocusIn);
  document.removeEventListener("click", handleDocumentClick);
  window.removeEventListener("scroll", handleScroll, true);
  window.removeEventListener("resize", handleResize);
  document.removeEventListener("keydown", handleKeyDown);
}

// Check if element is a text input we support
function isSupportedInput(el) {
  if (!el) return false;
  
  // Exclude elements inside our own Shadow DOM
  if (containerDiv && containerDiv.contains(el)) return false;

  const tagName = el.tagName.toLowerCase();
  
  if (tagName === "textarea") return true;
  
  if (el.getAttribute("contenteditable") === "true") return true;
  
  if (tagName === "input") {
    const type = el.type ? el.type.toLowerCase() : "text";
    // Exclude password, numbers, dates, files, checkbox/radios, etc.
    const supportedTypes = ["text", "search", "url"];
    return supportedTypes.includes(type) && !el.readOnly && !el.disabled;
  }
  
  return false;
}

function handleFocusIn(e) {
  if (!isExtensionEnabled) return;
  
  const target = e.target;
  if (isSupportedInput(target)) {
    activeInputField = target;
    createUI();
    showFloatingButton();
    updateUIPosition();
  }
}

function handleDocumentClick(e) {
  if (!activeInputField) return;

  // Don't close if clicking inside our shadow root
  if (containerDiv && e.target === containerDiv) return;
  
  // Check if click path goes through the shadow container
  const path = e.composedPath();
  if (containerDiv && path.includes(containerDiv)) {
    return;
  }

  // If clicking outside the active input field and outside our UI, hide the UI
  if (e.target !== activeInputField) {
    // Small delay to check if focus shifted to another supported input
    setTimeout(() => {
      if (document.activeElement !== activeInputField && !isSupportedInput(document.activeElement)) {
        hideUI();
      }
    }, 100);
  }
}

function handleScroll() {
  if (activeInputField) {
    // Use requestAnimationFrame for smooth repositioning
    requestAnimationFrame(updateUIPosition);
  }
}

function handleResize() {
  if (activeInputField) {
    updateUIPosition();
  }
}

function handleKeyDown(e) {
  // Alt + G shortcut to trigger correction
  if (e.altKey && (e.key === "g" || e.key === "G")) {
    if (activeInputField && isSupportedInput(activeInputField)) {
      e.preventDefault();
      // If card isn't open, open it and start correction
      createUI();
      showSuggestionCard();
      triggerCorrection();
    }
  }
}

// Create the Shadow DOM elements
function createUI() {
  if (containerDiv) return;

  containerDiv = document.createElement("div");
  containerDiv.id = "writix-shadow-root";
  // Zero-size fixed overlay container to prevent scrollbar layout issues
  containerDiv.style.position = "fixed";
  containerDiv.style.top = "0";
  containerDiv.style.left = "0";
  containerDiv.style.width = "0";
  containerDiv.style.height = "0";
  containerDiv.style.pointerEvents = "none";
  containerDiv.style.zIndex = "2147483647"; // Maximum z-index
  containerDiv.style.overflow = "visible";

  shadowRoot = containerDiv.attachShadow({ mode: "open" });

  // Injects our compiled stylesheet content inside a style tag (CSP safe)
  const styleEl = document.createElement("style");
  styleEl.id = "writix-styles";
  if (cachedStylesText) {
    styleEl.textContent = cachedStylesText;
  } else {
    // Fallback if not cached yet
    chrome.runtime.sendMessage({ type: "GET_CSS" }, (response) => {
      if (response && response.success) {
        cachedStylesText = response.css;
        styleEl.textContent = cachedStylesText;
      }
    });
  }
  shadowRoot.appendChild(styleEl);

  // 1. Floating Action Button
  floatingButton = document.createElement("button");
  floatingButton.className = "fixed flex items-center gap-1.5 px-3 py-1.5 bg-primary-500 hover:bg-primary-600 text-white rounded-full shadow-lg text-xs font-semibold cursor-pointer transition-all duration-200 hover:scale-105 select-none pointer-events-auto active:scale-95 animate-fade-in border-none outline-none";
  floatingButton.innerHTML = `
    <span class="text-sm">✨</span>
    <span>Fix with Writix</span>
  `;
  
  // Prevent focus loss on active field when clicking
  floatingButton.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });
  
  floatingButton.addEventListener("click", (e) => {
    e.stopPropagation();
    showSuggestionCard();
    triggerCorrection();
  });

  shadowRoot.appendChild(floatingButton);

  // 2. Suggestions Card
  suggestionCard = document.createElement("div");
  suggestionCard.className = "fixed w-80 max-w-sm bg-white rounded-xl shadow-2xl border border-gray-100 flex flex-col overflow-hidden transition-all duration-250 pointer-events-auto animate-slide-up hidden font-sans";
  
  // Prevent focus loss when clicking card
  suggestionCard.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });

  shadowRoot.appendChild(suggestionCard);
  document.body.appendChild(containerDiv);
}

function updateUIPosition() {
  if (!activeInputField || !floatingButton) return;

  const rect = activeInputField.getBoundingClientRect();
  
  // If input is not visible (scrolled out of viewport), hide our UI
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
    floatingButton.style.display = "none";
    if (suggestionCard) suggestionCard.style.display = "none";
    return;
  } else {
    floatingButton.style.display = (suggestionCard && suggestionCard.style.display === "block") ? "none" : "flex";
  }

  const btnHeight = 32;
  const btnWidth = 115;

  // Position at bottom-right inside/near text area
  let top = rect.bottom - btnHeight - 8;
  let left = rect.right - btnWidth - 12;

  // Adjust for single-line small inputs
  if (rect.height < 48) {
    top = rect.top + (rect.height - btnHeight) / 2;
    left = rect.right + 6;
  }

  // Keep floating button in screen bounds
  left = Math.max(8, Math.min(left, window.innerWidth - btnWidth - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - btnHeight - 8));

  floatingButton.style.top = `${top}px`;
  floatingButton.style.left = `${left}px`;

  // Update card position if open
  if (suggestionCard && suggestionCard.style.display === "block") {
    positionSuggestionCard(rect);
  }
}

function positionSuggestionCard(inputRect) {
  if (!suggestionCard) return;

  const cardWidth = 340;
  const cardHeight = suggestionCard.offsetHeight || 280;

  // Place below input field, aligned right
  let top = inputRect.bottom + 8;
  let left = inputRect.right - cardWidth;

  // If not enough room below, show above
  if (top + cardHeight > window.innerHeight) {
    top = inputRect.top - cardHeight - 8;
  }
  
  // Keep card in horizontal screen bounds
  left = Math.max(8, Math.min(left, window.innerWidth - cardWidth - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - cardHeight - 8));

  suggestionCard.style.top = `${top}px`;
  suggestionCard.style.left = `${left}px`;
}

function showFloatingButton() {
  if (floatingButton) {
    floatingButton.style.display = "flex";
  }
}

function showSuggestionCard() {
  if (floatingButton) {
    floatingButton.style.display = "none";
  }
  if (suggestionCard) {
    suggestionCard.style.display = "block";
    suggestionCard.classList.remove("hidden");
    
    // Initial positioning before inner content renders
    if (activeInputField) {
      positionSuggestionCard(activeInputField.getBoundingClientRect());
    }
  }
}

function hideUI() {
  if (floatingButton) {
    floatingButton.style.display = "none";
  }
  if (suggestionCard) {
    suggestionCard.style.display = "none";
    suggestionCard.classList.add("hidden");
  }
  activeInputField = null;
}

function removeUI() {
  if (containerDiv) {
    containerDiv.remove();
    containerDiv = null;
    shadowRoot = null;
    floatingButton = null;
    suggestionCard = null;
  }
  activeInputField = null;
}

// Get the text from the active input element
function getActiveText() {
  if (!activeInputField) return "";
  if (activeInputField.tagName.toLowerCase() === "div") {
    return activeInputField.innerText || "";
  }
  return activeInputField.value || "";
}

// Update the active input element with corrected text
function setActiveText(text) {
  if (!activeInputField) return;
  
  if (activeInputField.tagName.toLowerCase() === "div") {
    activeInputField.innerText = text;
  } else {
    activeInputField.value = text;
  }
  
  // Trigger input and change events so site frameworks (React/Vue) detect the change
  activeInputField.dispatchEvent(new Event("input", { bubbles: true }));
  activeInputField.dispatchEvent(new Event("change", { bubbles: true }));
}

function triggerCorrection() {
  const text = getActiveText().trim();
  
  if (!text) {
    renderEmptyState();
    return;
  }

  renderLoadingState();
  
  chrome.runtime.sendMessage(
    {
      type: "CORRECT_TEXT",
      text: text,
      tone: currentTone
    },
    (response) => {
      // Check for runtime errors
      if (chrome.runtime.lastError) {
        renderErrorState(chrome.runtime.lastError.message || "Could not connect to service worker.");
        return;
      }

      if (response && response.success) {
        lastCorrectedText = response.correctedText;
        renderCorrectionState(text, response.correctedText, response.explanation, response.changes);
      } else {
        renderErrorState(response?.error || "Failed to process text.");
      }
    }
  );
}

// --- RENDERING CARD STATES ---

function renderHeader() {
  return `
    <div class="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
      <div class="flex items-center gap-1.5">
        <span class="flex items-center justify-center w-5 h-5 bg-primary-500 rounded text-white text-[10px] font-bold">W</span>
        <span class="text-sm font-semibold text-gray-800">Writix AI</span>
        <span class="text-[10px] bg-primary-100 text-primary-700 px-1.5 py-0.5 rounded-full font-medium capitalize">${currentTone}</span>
      </div>
      <button id="writix-close-btn" class="text-gray-400 hover:text-gray-600 border-none bg-transparent cursor-pointer text-lg p-0 font-light flex items-center justify-center w-6 h-6 hover:bg-gray-100 rounded-full">&times;</button>
    </div>
  `;
}

function renderEmptyState() {
  suggestionCard.innerHTML = `
    ${renderHeader()}
    <div class="p-5 flex flex-col items-center text-center">
      <div class="text-3xl mb-2">✍️</div>
      <h3 class="text-sm font-semibold text-gray-700 mb-1">No text detected</h3>
      <p class="text-xs text-gray-500 max-w-[240px] leading-relaxed">Please write some text in the input field first before clicking correction.</p>
      <button id="writix-dismiss-btn" class="mt-4 px-4 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold cursor-pointer border-none transition-colors">Dismiss</button>
    </div>
  `;
  attachCardEvents();
}

function renderLoadingState() {
  suggestionCard.innerHTML = `
    ${renderHeader()}
    <div class="p-6 flex flex-col items-center justify-center text-center">
      <div class="w-8 h-8 border-3 border-primary-200 border-t-primary-500 rounded-full animate-spin mb-3"></div>
      <h3 class="text-sm font-semibold text-gray-700 mb-1">Polishing your writing...</h3>
      <p class="text-xs text-gray-500 animate-pulse-slow">Applying grammar & tone correction</p>
    </div>
  `;
  // Reposition in case height changed
  if (activeInputField) positionSuggestionCard(activeInputField.getBoundingClientRect());
  attachCardEvents();
}

function renderErrorState(errorMessage) {
  // Identify if API key error
  const isKeyError = errorMessage.includes("API Key") || errorMessage.includes("key");
  
  suggestionCard.innerHTML = `
    ${renderHeader()}
    <div class="p-5 flex flex-col items-center text-center">
      <div class="text-3xl mb-2">⚠️</div>
      <h3 class="text-sm font-semibold text-red-600 mb-1">Oops! Something went wrong</h3>
      <p class="text-xs text-gray-500 max-w-[250px] leading-relaxed mb-4">${errorMessage}</p>
      
      ${isKeyError ? `
        <div class="text-[11px] bg-amber-50 text-amber-800 p-2 rounded-lg border border-amber-200 mb-4 max-w-[260px] leading-normal">
          <strong>How to fix:</strong> Click the Writix (W) icon in your browser's toolbar, input your Gemini/OpenAI API Key, and save.
        </div>
      ` : ''}

      <div class="flex gap-2">
        <button id="writix-retry-btn" class="px-4 py-1.5 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-xs font-semibold cursor-pointer border-none transition-colors">Retry</button>
        <button id="writix-dismiss-btn" class="px-4 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold cursor-pointer border-none transition-colors">Close</button>
      </div>
    </div>
  `;
  if (activeInputField) positionSuggestionCard(activeInputField.getBoundingClientRect());
  
  // Attach retry handler
  const retryBtn = shadowRoot.getElementById("writix-retry-btn");
  if (retryBtn) {
    retryBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerCorrection();
    });
  }
  attachCardEvents();
}

function renderCorrectionState(originalText, correctedText, explanation, changes) {
  const diffHtml = generateDiffHtml(originalText, correctedText);
  
  // Generate list of highlights / revisions
  let changesListHtml = "";
  if (changes && changes.length > 0) {
    changesListHtml = `
      <div class="mt-3.5 border-t border-gray-100 pt-3">
        <h4 class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">Key Improvements</h4>
        <div class="flex flex-col gap-2 max-h-24 overflow-y-auto pr-1">
          ${changes.map(change => {
            let badgeClass = "bg-blue-50 text-blue-700 border-blue-100";
            if (change.type === "spelling") badgeClass = "bg-amber-50 text-amber-700 border-amber-100";
            if (change.type === "clarity") badgeClass = "bg-green-50 text-green-700 border-green-100";
            
            return `
              <div class="flex items-start gap-2 text-xs leading-normal">
                <span class="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded border ${badgeClass} mt-0.5 shrink-0">${change.type || 'edit'}</span>
                <span class="text-gray-600">
                  Replace <span class="line-through text-red-500 font-mono">${escapeHtml(change.original)}</span> with 
                  <span class="font-semibold text-gray-800">${escapeHtml(change.corrected)}</span>
                </span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  suggestionCard.innerHTML = `
    ${renderHeader()}
    <div class="p-4 flex flex-col flex-1 overflow-hidden">
      
      <!-- Diff comparison box -->
      <div class="flex-1 overflow-y-auto max-h-40 min-h-[80px] bg-gray-50 border border-gray-100 rounded-lg p-3 text-xs leading-relaxed text-gray-700 font-normal">
        ${diffHtml}
      </div>

      <!-- Explanation -->
      <p class="text-[11px] text-gray-500 mt-2 italic flex items-center gap-1 leading-normal shrink-0">
        <span>💡</span> <span>${escapeHtml(explanation)}</span>
      </p>

      ${changesListHtml}

      <!-- Actions Footer -->
      <div class="flex items-center justify-between mt-4 pt-3 border-t border-gray-100 shrink-0">
        <span class="text-[10px] text-gray-400 font-medium">Shortcut: Alt + G</span>
        
        <div class="flex gap-2">
          <button id="writix-copy-btn" class="flex items-center gap-1 px-3 py-1.5 bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-lg text-xs font-semibold cursor-pointer transition-colors">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3"></path></svg>
            <span>Copy</span>
          </button>
          
          <button id="writix-replace-btn" class="flex items-center gap-1 px-3.5 py-1.5 bg-primary-500 hover:bg-primary-600 text-white rounded-lg text-xs font-semibold cursor-pointer transition-colors border-none">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>
            <span>Replace</span>
          </button>
        </div>
      </div>
    </div>
  `;

  if (activeInputField) positionSuggestionCard(activeInputField.getBoundingClientRect());

  // Attach button triggers
  const replaceBtn = shadowRoot.getElementById("writix-replace-btn");
  replaceBtn.addEventListener("click", () => {
    setActiveText(lastCorrectedText);
    hideUI();
  });

  const copyBtn = shadowRoot.getElementById("writix-copy-btn");
  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(lastCorrectedText).then(() => {
      const copySpan = copyBtn.querySelector("span");
      const originalText = copySpan.innerText;
      copySpan.innerText = "Copied!";
      copyBtn.classList.add("bg-green-50", "border-green-300", "text-green-700");
      setTimeout(() => {
        copySpan.innerText = originalText;
        copyBtn.classList.remove("bg-green-50", "border-green-300", "text-green-700");
      }, 1500);
    });
  });

  attachCardEvents();
}

function attachCardEvents() {
  const closeBtn = shadowRoot.getElementById("writix-close-btn");
  if (closeBtn) {
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hideUI();
    });
  }

  const dismissBtn = shadowRoot.getElementById("writix-dismiss-btn");
  if (dismissBtn) {
    dismissBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      hideUI();
    });
  }
}

// Helper to escape HTML tags to prevent cross-site scripting (XSS)
function escapeHtml(text) {
  if (!text) return "";
  const div = document.createElement("div");
  div.innerText = text;
  return div.innerHTML;
}

// Dynamic word-by-word diff algorithm
function generateDiffHtml(oldStr, newStr) {
  if (!oldStr) return escapeHtml(newStr);
  
  // Clean whitespace split
  const oldWords = oldStr.split(/(\s+)/);
  const newWords = newStr.split(/(\s+)/);
  
  // LCS Dynamic Programming Table
  const dp = Array(oldWords.length + 1).fill().map(() => Array(newWords.length + 1).fill(0));
  
  for (let i = 1; i <= oldWords.length; i++) {
    for (let j = 1; j <= newWords.length; j++) {
      if (oldWords[i - 1] === newWords[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  
  // Backtracking path
  let i = oldWords.length;
  let j = newWords.length;
  const diff = [];
  
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldWords[i - 1] === newWords[j - 1]) {
      diff.unshift({ type: "equal", val: oldWords[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      diff.unshift({ type: "insert", val: newWords[j - 1] });
      j--;
    } else {
      diff.unshift({ type: "delete", val: oldWords[i - 1] });
      i--;
    }
  }
  
  // Turn differences into styled HTML
  return diff.map(part => {
    if (part.type === "insert") {
      // Don't format raw whitespace inserts unless necessary
      if (part.val.trim() === "") return part.val;
      return `<ins class="bg-green-100 text-green-800 no-underline px-1 rounded mx-0.5 font-medium border-b border-green-300">${escapeHtml(part.val)}</ins>`;
    } else if (part.type === "delete") {
      if (part.val.trim() === "") return "";
      return `<del class="bg-red-50 text-red-500 line-through px-0.5 rounded mx-0.5 decoration-red-300">${escapeHtml(part.val)}</del>`;
    } else {
      return escapeHtml(part.val);
    }
  }).join("");
}
