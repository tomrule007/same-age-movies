// Cached DOM element references, looked up once when the module loads.
// Module scripts are deferred, so the document is parsed by then.
export const menuBtn = document.getElementById("menu-btn");
export const menuPanel = document.getElementById("menu-panel");
export const menuClose = document.getElementById("menu-close");
export const menuSaveBtn = document.getElementById("menu-save-btn");
export const menuError = document.getElementById("menu-error");
export const savedBtn = document.getElementById("saved-btn");
export const shareAppBtn = document.getElementById("share-app-btn");
export const savedPanel = document.getElementById("saved-panel");
export const savedClose = document.getElementById("saved-close");
export const savedListEl = document.getElementById("saved-list");
export const savedCountEl = document.getElementById("saved-count");
export const searchPanel = document.getElementById("search-panel");
export const searchInput = document.getElementById("movie-search-input");
export const searchResults = document.getElementById("search-results");
export const adultSelect = document.getElementById("adult-select");
export const kidSelect = document.getElementById("kid-select");
export const comparisonSummary = document.getElementById("comparison-summary");
export const adultsListEl = document.getElementById("adults-list");
export const kidsListEl = document.getElementById("kids-list");
export const newAdultName = document.getElementById("new-adult-name");
export const newAdultAdd = document.getElementById("new-adult-add");
export const newKidName = document.getElementById("new-kid-name");
export const newKidAdd = document.getElementById("new-kid-add");
export const feedEl = document.getElementById("feed");
export const scrollHintEl = document.getElementById("scroll-hint");
export const ratingToggleEl = document.getElementById("rating-toggle");
export const quickRatingEl = document.getElementById("quick-rating-toggle");
export const densityDropdown = document.getElementById("density-dropdown");
export const densityDropdownOptions = document.getElementById("density-dropdown-options");
export const densityMenuBtn = document.getElementById("density-menu-btn");
export const densityToggleEl = document.getElementById("density-toggle");
export const sizeTwoBtn = document.getElementById("size-two");
export const sizeOneBtn = document.getElementById("size-one");
export const detailModal = document.getElementById("detail-modal");
export const splashOverlay = document.getElementById("splash-overlay");
export const splashStartBtn = document.getElementById("splash-start-btn");
export const detailClose = document.getElementById("detail-close");
export const detailBody = document.getElementById("detail-body");

// Toast
export const toastEl = document.getElementById("toast");
export const toastMsgEl = document.getElementById("toast-msg");
export const toastActionEl = document.getElementById("toast-action");

// Navbar / comparison editor
export const navbarEl = document.querySelector(".navbar");
export const appMainEl = document.getElementById("app-main");
export const comparisonDoneBtn = document.getElementById("comparison-done-btn");
export const regionRow = document.getElementById("region-row");
export const regionPanel = document.getElementById("region-panel");
export const regionPanelClose = document.getElementById("region-panel-close");
export const regionModalSearch = document.getElementById("region-modal-search");
export const regionModalList = document.getElementById("region-modal-list");

// ---- Back-to-origin scroll button ----
// A small floating button that returns the user to the card the feed
// originally opened on (today's closest match). It only appears once
// they've scrolled a few cards away, points up or down depending on
// which direction gets them back, and stays out of the way of the movie
// detail drawer.
export const scrollReturnBtn = document.getElementById("scroll-return-btn");
export const splashStartBtnBottom = document.getElementById("splash-start-btn-bottom");
export const wizardOverlay = document.getElementById("wizard-overlay");
export const wizardNextBtn = document.getElementById("wizard-next-btn");
export const wizardBackBtn = document.getElementById("wizard-back-btn");
export const wizardPanels = Array.from(document.querySelectorAll(".wizard-panel"));
export const wizardDots = Array.from(document.querySelectorAll(".wizard-step-dot"));
export const wizardLines = Array.from(document.querySelectorAll(".wizard-step-line"));
export const wizardRegionSearch = document.getElementById("wizard-region-search");
export const wizardRegionList = document.getElementById("wizard-region-list");
export const detailHandle = document.querySelector("#detail-head .detail-handle");

// Drag the handle area down to dismiss. The content below scrolls natively,
// so reading a long overview never fights the close gesture.
export const detailContent = document.getElementById("detail-content");
export const detailHead = document.getElementById("detail-head");
export const detailScroll = document.getElementById("detail-scroll");

// Shared-link landing view
export const sharedOverlay = document.getElementById("shared-overlay");
export const sharedBody = document.getElementById("shared-body");
