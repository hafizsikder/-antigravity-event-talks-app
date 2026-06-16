// Global State
let releaseNotes = [];
let currentFilter = 'all';
let searchQuery = '';
let selectedUpdate = null;

// DOM Elements
const refreshBtn = document.getElementById('refresh-btn');
const refreshIcon = document.getElementById('refresh-icon');
const syncDot = document.getElementById('sync-dot');
const syncText = document.getElementById('sync-text');
const searchInput = document.getElementById('search-input');
const timelineContainer = document.getElementById('timeline-container');
const loadingState = document.getElementById('loading-state');
const errorState = document.getElementById('error-state');
const errorMessage = document.getElementById('error-message');
const retryBtn = document.getElementById('retry-btn');
const emptyState = document.getElementById('empty-state');
const resetFiltersBtn = document.getElementById('reset-filters-btn');

// Stats Elements
const statTotalDays = document.getElementById('stat-total-days');
const statTotalItems = document.getElementById('stat-total-items');
const countAllBadge = document.getElementById('count-all');
const countFeatureBadge = document.getElementById('count-feature');
const countIssueBadge = document.getElementById('count-issue');
const countChangedBadge = document.getElementById('count-changed');
const countDeprecatedBadge = document.getElementById('count-deprecated');

// Modal Elements
const tweetModal = document.getElementById('tweet-modal');
const modalCloseBtn = document.getElementById('tweet-close-btn');
const previewDate = document.getElementById('preview-date');
const previewType = document.getElementById('preview-type');
const previewOriginalText = document.getElementById('preview-original-text');
const tweetTextarea = document.getElementById('tweet-textarea');
const charCount = document.getElementById('char-count');
const charProgress = document.getElementById('char-progress');
const charWarning = document.getElementById('char-warning');
const tweetCopyBtn = document.getElementById('tweet-copy-btn');
const tweetShareBtn = document.getElementById('tweet-share-btn');

// Progress Ring Configuration
const ringRadius = 10;
const ringCircumference = 2 * Math.PI * ringRadius;

// Initialize SVG Progress Ring
if (charProgress) {
    charProgress.style.strokeDasharray = `${ringCircumference} ${ringCircumference}`;
    charProgress.style.strokeDashoffset = ringCircumference;
}

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    fetchReleaseNotes();
    setupEventListeners();
});

// Setup Event Listeners
function setupEventListeners() {
    // Refresh handlers
    refreshBtn.addEventListener('click', () => fetchReleaseNotes(true));
    retryBtn.addEventListener('click', () => fetchReleaseNotes(true));
    
    // Search handler with basic debounce/input checking
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase().trim();
        renderTimeline();
    });
    
    // Filter selectors
    const filterButtons = document.querySelectorAll('.filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentFilter = btn.dataset.type;
            renderTimeline();
        });
    });

    // Reset filters empty state button
    resetFiltersBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        currentFilter = 'all';
        filterButtons.forEach(btn => {
            if (btn.dataset.type === 'all') btn.classList.add('active');
            else btn.classList.remove('active');
        });
        renderTimeline();
    });

    // Modal Close
    modalCloseBtn.addEventListener('click', closeComposerModal);
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) closeComposerModal();
    });

    // Tweet text change (character count recalculation)
    tweetTextarea.addEventListener('input', updateCharCount);

    // Share & Copy triggers
    tweetCopyBtn.addEventListener('click', copyTweetText);
    tweetShareBtn.addEventListener('click', shareOnTwitter);
}

// Fetch Notes from API
async function fetchReleaseNotes(forceRefresh = false) {
    setLoadingState(true);
    
    try {
        const url = `/api/release-notes${forceRefresh ? '?refresh=true' : ''}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const result = await response.json();
        
        if (result.status === 'error') {
            throw new Error(result.message);
        }
        
        releaseNotes = result.data;
        updateSyncIndicator(result.last_fetched, result.source === 'cache');
        calculateStats();
        renderTimeline();
        
        if (forceRefresh) {
            showToast('Release notes successfully refreshed!', 'success');
        }
    } catch (err) {
        console.error('Fetch error:', err);
        showErrorState(err.message || 'Could not fetch release notes.');
    } finally {
        setLoadingState(false);
    }
}

// Toggle Loading Spinner/State
function setLoadingState(isLoading) {
    if (isLoading) {
        refreshIcon.classList.add('spin');
        refreshBtn.disabled = true;
        
        if (releaseNotes.length === 0) {
            loadingState.classList.remove('hidden');
            timelineContainer.classList.add('hidden');
            errorState.classList.add('hidden');
            emptyState.classList.add('hidden');
        }
    } else {
        refreshIcon.classList.remove('spin');
        refreshBtn.disabled = false;
        loadingState.classList.add('hidden');
    }
}

// Show Error UI
function showErrorState(message) {
    errorMessage.textContent = message;
    errorState.classList.remove('hidden');
    timelineContainer.classList.add('hidden');
    emptyState.classList.add('hidden');
    loadingState.classList.add('hidden');
}

// Update last sync text
function updateSyncIndicator(isoString, isCached) {
    if (!isoString) return;
    const date = new Date(isoString);
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    
    syncDot.classList.add('pulse');
    syncText.textContent = `Synced at ${timeStr}${isCached ? ' (cached)' : ''}`;
}

// Stats computations
function calculateStats() {
    statTotalDays.textContent = releaseNotes.length;
    
    let totalItems = 0;
    let counts = {
        Feature: 0,
        Issue: 0,
        Changed: 0,
        Deprecated: 0
    };
    
    releaseNotes.forEach(day => {
        day.updates.forEach(update => {
            totalItems++;
            // Map types into standardized categories
            const type = update.type;
            if (counts[type] !== undefined) {
                counts[type]++;
            }
        });
    });
    
    statTotalItems.textContent = totalItems;
    countAllBadge.textContent = totalItems;
    countFeatureBadge.textContent = counts.Feature;
    countIssueBadge.textContent = counts.Issue;
    countChangedBadge.textContent = counts.Changed;
    countDeprecatedBadge.textContent = counts.Deprecated;
}

// Filter and render the release notes
function renderTimeline() {
    timelineContainer.innerHTML = '';
    
    // Filter updates
    let filteredNotes = [];
    let matchCount = 0;
    
    releaseNotes.forEach(day => {
        // Filter updates inside the day card
        const matchedUpdates = day.updates.filter(update => {
            // Type match check
            const typeMatch = currentFilter === 'all' || update.type.toLowerCase() === currentFilter.toLowerCase();
            
            // Search query check
            const textMatch = !searchQuery || 
                update.type.toLowerCase().includes(searchQuery) ||
                update.content_text.toLowerCase().includes(searchQuery) ||
                day.date.toLowerCase().includes(searchQuery);
                
            return typeMatch && textMatch;
        });
        
        if (matchedUpdates.length > 0) {
            filteredNotes.push({
                ...day,
                updates: matchedUpdates
            });
            matchCount += matchedUpdates.length;
        }
    });
    
    // Show empty state if nothing matches
    if (filteredNotes.length === 0) {
        emptyState.classList.remove('hidden');
        timelineContainer.classList.add('hidden');
        return;
    }
    
    emptyState.classList.add('hidden');
    timelineContainer.classList.remove('hidden');
    
    // Render HTML Cards
    filteredNotes.forEach((day, index) => {
        const card = document.createElement('article');
        card.className = 'timeline-card';
        card.id = `release-${day.date.replace(/[^a-zA-Z0-9]/g, '_')}`;
        
        // Inner Timeline dot
        const dot = document.createElement('div');
        dot.className = 'timeline-dot';
        card.appendChild(dot);
        
        // Card Header
        const header = document.createElement('div');
        header.className = 'card-header';
        
        const dateContainer = document.createElement('div');
        dateContainer.className = 'card-date-container';
        
        // Calendar SVG Icon
        dateContainer.innerHTML = `
            <svg class="calendar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span class="card-date">${day.date}</span>
        `;
        
        const docLink = document.createElement('a');
        docLink.className = 'doc-link';
        docLink.href = day.link;
        docLink.target = '_blank';
        docLink.rel = 'noopener noreferrer';
        docLink.ariaLabel = `Open original documentation for ${day.date}`;
        docLink.innerHTML = `
            <span>Docs</span>
            <svg class="link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                <polyline points="15 3 21 3 21 9"></polyline>
                <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
        `;
        
        header.appendChild(dateContainer);
        header.appendChild(docLink);
        card.appendChild(header);
        
        // Card Body (Items)
        const body = document.createElement('div');
        body.className = 'card-body';
        
        day.updates.forEach((update, uIdx) => {
            const updateItem = document.createElement('div');
            updateItem.className = 'update-item';
            
            const meta = document.createElement('div');
            meta.className = 'update-meta';
            
            const badgeClass = update.type.toLowerCase();
            const badge = document.createElement('span');
            badge.className = `badge ${badgeClass}`;
            badge.textContent = update.type;
            
            meta.appendChild(badge);
            updateItem.appendChild(meta);
            
            const content = document.createElement('div');
            content.className = 'update-content';
            content.innerHTML = update.content_html;
            updateItem.appendChild(content);
            
            // Tweet trigger button
            const tweetBtn = document.createElement('button');
            tweetBtn.className = 'tweet-action-btn';
            tweetBtn.id = `tweet-btn-${index}-${uIdx}`;
            tweetBtn.ariaLabel = `Tweet about this ${update.type} update from ${day.date}`;
            tweetBtn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path>
                </svg>
                <span>Tweet Update</span>
            `;
            
            // Bind click to open tweet composer
            tweetBtn.addEventListener('click', () => {
                openComposerModal(day.date, day.link, update);
            });
            
            updateItem.appendChild(tweetBtn);
            body.appendChild(updateItem);
        });
        
        card.appendChild(body);
        timelineContainer.appendChild(card);
    });
}

// Open Composer Modal
function openComposerModal(date, link, update) {
    selectedUpdate = { date, link, ...update };
    
    previewDate.textContent = date;
    previewType.textContent = update.type;
    previewType.className = `preview-type badge ${update.type.toLowerCase()}`;
    previewOriginalText.textContent = update.content_text;
    
    // Compose Default Tweet text
    // Format: 📢 BigQuery Update ([Date] - [Type]):
    // [Text contents...]
    // Full notes: [Link]
    const headerText = `📢 BigQuery Update (${date} - ${update.type}):\n\n`;
    const footerText = `\n\nRead details: ${link}`;
    
    // Calculate space remaining for update content
    const availableLength = 280 - headerText.length - footerText.length;
    let mainContentText = update.content_text;
    
    if (mainContentText.length > availableLength) {
        mainContentText = mainContentText.substring(0, availableLength - 3) + '...';
    }
    
    tweetTextarea.value = `${headerText}${mainContentText}${footerText}`;
    
    tweetModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden'; // block page scrolling
    updateCharCount();
    tweetTextarea.focus();
}

// Close Composer Modal
function closeComposerModal() {
    tweetModal.classList.add('hidden');
    document.body.style.overflow = ''; // restore scrolling
    selectedUpdate = null;
}

// Update Character count and circular indicator
function updateCharCount() {
    const text = tweetTextarea.value;
    const count = text.length;
    charCount.textContent = `${count} / 280`;
    
    // Calculate percentage for circular bar
    const percentage = Math.min(count / 280, 1.0);
    const offset = ringCircumference - (percentage * ringCircumference);
    
    if (charProgress) {
        charProgress.style.strokeDashoffset = offset;
        
        // Color transition for circle indicator
        if (count > 280) {
            charProgress.style.stroke = 'var(--accent-rose)';
            charCount.style.color = 'var(--accent-rose)';
            charWarning.classList.remove('hidden');
        } else if (count > 250) {
            charProgress.style.stroke = 'var(--accent-amber)';
            charCount.style.color = 'var(--accent-amber)';
            charWarning.classList.add('hidden');
        } else {
            charProgress.style.stroke = 'var(--accent-blue)';
            charCount.style.color = 'var(--text-secondary)';
            charWarning.classList.add('hidden');
        }
    }
}

// Copy Tweet Content to Clipboard
async function copyTweetText() {
    const text = tweetTextarea.value;
    if (!text.trim()) return;
    
    try {
        await navigator.clipboard.writeText(text);
        showToast('Tweet copied to clipboard!', 'success');
    } catch (err) {
        console.error('Clipboard copy failed:', err);
        showToast('Failed to copy text. Please select and copy manually.', 'error');
    }
}

// Open Twitter share intent
function shareOnTwitter() {
    const text = tweetTextarea.value;
    if (!text.trim()) return;
    
    const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(intentUrl, '_blank', 'noopener,noreferrer');
    closeComposerModal();
    showToast('Redirected to Twitter composer!', 'success');
}

// Toast notification helper
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = '💡';
    if (type === 'success') icon = '✅';
    if (type === 'error') icon = '❌';
    
    toast.innerHTML = `
        <span>${icon}</span>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Auto remove after 3.5s
    setTimeout(() => {
        toast.classList.add('fade-out');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 3500);
}
