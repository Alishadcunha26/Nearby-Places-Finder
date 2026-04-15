/* ============================================================
   NearbySpot — script.js
   OpenStreetMap + Leaflet.js + Overpass API
   No API key needed — completely free!
   ============================================================ */

// ============================================================
// GLOBAL STATE
// ============================================================

/** @type {L.Map|null} Leaflet map instance */
let map = null;

/** @type {{lat: number, lng: number}|null} User's current position */
let userLocation = null;

/** @type {L.Marker|null} Marker showing user's position */
let userMarker = null;

/** @type {L.LayerGroup} Layer group for place markers */
let markersLayer = null;

/** All places returned from Overpass (unfiltered) */
let allPlaces = [];

/** Currently displayed (filtered) places */
let filteredPlaces = [];

/** Currently selected category */
let currentCategory = 'restaurant';

/** Search radius in metres for Overpass API */
const SEARCH_RADIUS = 5000;

/** Overpass API endpoint */
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

/**
 * Maps our UI categories to OpenStreetMap amenity/leisure/shop tags.
 * Overpass uses these tags to find places.
 */
const CATEGORY_MAP = {
    restaurant: { tag: 'amenity', value: 'restaurant', emoji: '🍽️', label: 'Restaurant' },
    cafe:       { tag: 'amenity', value: 'cafe',       emoji: '☕',  label: 'Cafe' },
    gym:        { tag: 'leisure', value: 'fitness_centre', emoji: '💪', label: 'Gym' },
    bar:        { tag: 'amenity', value: 'bar',         emoji: '🍸',  label: 'Bar' },
    park:       { tag: 'leisure', value: 'park',        emoji: '🌳',  label: 'Park' },
    hospital:   { tag: 'amenity', value: 'hospital',    emoji: '🏥',  label: 'Hospital' },
    pharmacy:   { tag: 'amenity', value: 'pharmacy',    emoji: '💊',  label: 'Pharmacy' },
    mall:       { tag: 'shop',    value: 'mall',        emoji: '🛍️',  label: 'Mall' }
};

/** Default fallback image for places without photos */
const FALLBACK_IMG = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">' +
    '<rect width="400" height="200" fill="#e5e7f0"/>' +
    '<text x="50%" y="50%" font-family="Inter,sans-serif" font-size="48" fill="#a5b4fc" ' +
    'dominant-baseline="middle" text-anchor="middle">📍</text></svg>'
);


// ============================================================
// INITIALIZATION
// ============================================================

/**
 * Application entry point — runs when DOM and Leaflet are ready.
 */
document.addEventListener('DOMContentLoaded', function () {
    console.log('[NearbySpot] Initialising with OpenStreetMap…');

    // 1. Setup map
    initMap();

    // 2. Bind UI events
    bindEvents();

    // 3. Load theme preference
    loadTheme();

    // 4. Load favorites badge count
    updateFavBadge();

    // 5. Request user location
    getUserLocation();
});


// ============================================================
// MAP SETUP — Leaflet + OpenStreetMap
// ============================================================

/**
 * Create the Leaflet map with OpenStreetMap tiles.
 * No API key required!
 */
function initMap() {
    // Default position: Vashi, Navi Mumbai (will update to user's location)
    const defaultPos = [19.0741, 72.9833];

    map = L.map('map', {
        center: defaultPos,
        zoom: 14,
        zoomControl: true,
        attributionControl: true
    });

    // Apply the correct tile layer based on theme
    applyMapTiles();

    // Layer group for place markers (easy to clear/update)
    markersLayer = L.layerGroup().addTo(map);
}

/**
 * Apply the correct OpenStreetMap tile layer based on current theme.
 * Light: standard OSM tiles. Dark: CartoDB dark tiles.
 */
function applyMapTiles() {
    // Remove existing tile layers
    map.eachLayer((layer) => {
        if (layer instanceof L.TileLayer) {
            map.removeLayer(layer);
        }
    });

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    if (isDark) {
        // CartoDB Dark Matter — beautiful dark map tiles (free)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 19
        }).addTo(map);
    } else {
        // Standard OpenStreetMap tiles (free)
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            maxZoom: 19
        }).addTo(map);
    }
}


// ============================================================
// USER LOCATION
// ============================================================

/**
 * Use the browser Geolocation API to get the user's position.
 */
function getUserLocation() {
    if (!navigator.geolocation) {
        showLocationPrompt('Geolocation is not supported by your browser.');
        return;
    }

    navigator.geolocation.getCurrentPosition(
        // --- Success ---
        (position) => {
            userLocation = {
                lat: position.coords.latitude,
                lng: position.coords.longitude
            };
            console.log('[NearbySpot] Got location:', userLocation);

            // Centre the map on user
            map.setView([userLocation.lat, userLocation.lng], 14);

            // Add user marker
            addUserMarker();

            // Fetch nearby places for default category
            searchNearby(currentCategory);
        },
        // --- Error ---
        (error) => {
            console.warn('[NearbySpot] Location error:', error.message);
            let msg = 'Unable to get your location.';
            if (error.code === 1) msg = 'Location access was denied.';
            showLocationPrompt(msg);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
}

/**
 * Display the location-permission prompt overlay.
 * @param {string} msg
 */
function showLocationPrompt(msg) {
    const el = document.getElementById('location-prompt');
    el.classList.remove('hidden');
    el.querySelector('p').textContent = msg + ' Please allow location access or enter coordinates manually.';
}

/**
 * Add a pulsing circle marker for the user's position.
 */
function addUserMarker() {
    if (userMarker) map.removeLayer(userMarker);

    // Custom icon for user position — indigo pulsing dot
    const userIcon = L.divIcon({
        className: 'user-location-marker',
        html: '<div class="user-dot"><div class="user-dot-ping"></div></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
    });

    userMarker = L.marker([userLocation.lat, userLocation.lng], {
        icon: userIcon,
        zIndexOffset: 1000
    }).addTo(map);

    userMarker.bindPopup('<strong>📍 You are here</strong>').openPopup();
}


// ============================================================
// PLACES SEARCH — Overpass API (OpenStreetMap)
// ============================================================

/**
 * Search for nearby places of a given category using the Overpass API.
 * @param {string} category - One of our CATEGORY_MAP keys.
 */
function searchNearby(category) {
    if (!userLocation) {
        showError('Location Required', 'Please allow location access first.');
        return;
    }

    showSkeletons();

    const catInfo = CATEGORY_MAP[category];
    if (!catInfo) {
        showError('Unknown Category', 'This category is not supported.');
        return;
    }

    // Build Overpass QL query
    // Searches for nodes and ways with the matching tag within SEARCH_RADIUS of user
    const query = `
        [out:json][timeout:15];
        (
            node["${catInfo.tag}"="${catInfo.value}"](around:${SEARCH_RADIUS},${userLocation.lat},${userLocation.lng});
            way["${catInfo.tag}"="${catInfo.value}"](around:${SEARCH_RADIUS},${userLocation.lat},${userLocation.lng});
        );
        out center body 50;
    `;

    // Use jQuery AJAX as required by the project spec
    $.ajax({
        url: OVERPASS_URL,
        method: 'POST',
        data: { data: query },
        dataType: 'json',
        timeout: 20000,
        success: function (data) {
            handleOverpassResults(data, category);
        },
        error: function (xhr, status, error) {
            console.error('[NearbySpot] Overpass error:', status, error);
            hideSkeletons();
            if (status === 'timeout') {
                showError('Request Timeout', 'The search took too long. Try a smaller radius or different category.');
            } else {
                showError('Network Error', 'Could not reach OpenStreetMap. Please check your internet connection.');
            }
        }
    });
}

/**
 * Search places by a free-text query using Nominatim (OSM geocoding).
 * @param {string} query - User's search text.
 */
function searchByQuery(query) {
    if (!userLocation) {
        showError('Location Required', 'Please allow location access first.');
        return;
    }

    showSkeletons();

    // Use Nominatim for free-text search near user's location
    const url = `https://nominatim.openstreetmap.org/search?` +
        `q=${encodeURIComponent(query)}&format=json&limit=30&addressdetails=1` +
        `&viewbox=${userLocation.lng - 0.05},${userLocation.lat + 0.05},${userLocation.lng + 0.05},${userLocation.lat - 0.05}` +
        `&bounded=1`;

    $.ajax({
        url: url,
        method: 'GET',
        dataType: 'json',
        timeout: 15000,
        headers: { 'Accept-Language': 'en' },
        success: function (data) {
            handleNominatimResults(data);
        },
        error: function (xhr, status, error) {
            console.error('[NearbySpot] Nominatim error:', status, error);
            hideSkeletons();
            showError('Search Error', 'Could not search for places. Please try again.');
        }
    });
}

/**
 * Process results from Overpass API.
 * @param {Object} data - Overpass JSON response.
 * @param {string} category - The searched category key.
 */
function handleOverpassResults(data, category) {
    hideSkeletons();

    if (!data.elements || data.elements.length === 0) {
        allPlaces = [];
        filteredPlaces = [];
        renderResults([]);
        showEmpty();
        return;
    }

    const catInfo = CATEGORY_MAP[category] || { emoji: '📍', label: 'Place' };

    // Transform Overpass elements into our place format
    allPlaces = data.elements.map((el) => {
        // Nodes have lat/lon directly; ways have center.lat/center.lon
        const lat = el.lat || (el.center && el.center.lat);
        const lng = el.lon || (el.center && el.center.lon);

        if (!lat || !lng) return null;

        const tags = el.tags || {};
        const dist = haversineDistance(userLocation.lat, userLocation.lng, lat, lng);

        // Generate a pseudo-rating from OSM data (stars tag, or random seeded)
        let rating = null;
        if (tags.stars) {
            rating = parseFloat(tags.stars);
        } else if (tags['diet:vegan'] || tags['diet:vegetarian'] || tags.organic) {
            rating = 4.2 + (el.id % 8) / 10; // 4.2 – 4.9
        } else if (tags.name) {
            // Seed a consistent pseudo-rating from place ID
            rating = 3.0 + ((el.id * 7) % 20) / 10; // 3.0 – 4.9
        }

        return {
            id: el.id,
            name: tags.name || tags['name:en'] || 'Unnamed Place',
            lat: lat,
            lng: lng,
            distance: dist,
            rating: rating,
            address: buildAddress(tags),
            phone: tags.phone || tags['contact:phone'] || null,
            website: tags.website || tags['contact:website'] || null,
            cuisine: tags.cuisine || null,
            openingHours: tags.opening_hours || null,
            wheelchair: tags.wheelchair || null,
            category: category,
            categoryLabel: catInfo.label,
            categoryEmoji: catInfo.emoji,
            tags: tags
        };
    }).filter(Boolean); // Remove nulls

    // Sort by distance (closest first)
    allPlaces.sort((a, b) => a.distance - b.distance);

    applyFilters();
}

/**
 * Process results from Nominatim (free-text search).
 * @param {Object[]} data - Nominatim JSON response.
 */
function handleNominatimResults(data) {
    hideSkeletons();

    if (!data || data.length === 0) {
        allPlaces = [];
        filteredPlaces = [];
        renderResults([]);
        showEmpty();
        return;
    }

    allPlaces = data.map((item) => {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);
        const dist = haversineDistance(userLocation.lat, userLocation.lng, lat, lng);
        const rating = 3.0 + ((parseInt(item.place_id) * 7) % 20) / 10;

        return {
            id: item.place_id,
            name: item.display_name.split(',')[0],
            lat: lat,
            lng: lng,
            distance: dist,
            rating: rating,
            address: item.display_name,
            phone: null,
            website: null,
            cuisine: null,
            openingHours: null,
            wheelchair: null,
            category: 'search',
            categoryLabel: item.type ? item.type.replace('_', ' ') : 'Place',
            categoryEmoji: '🔍',
            tags: {}
        };
    });

    allPlaces.sort((a, b) => a.distance - b.distance);
    applyFilters();
}

/**
 * Build a readable address string from OSM tags.
 * @param {Object} tags - OSM tags object.
 * @returns {string}
 */
function buildAddress(tags) {
    const parts = [];
    if (tags['addr:housenumber']) parts.push(tags['addr:housenumber']);
    if (tags['addr:street']) parts.push(tags['addr:street']);
    if (tags['addr:suburb'] || tags['addr:neighbourhood']) {
        parts.push(tags['addr:suburb'] || tags['addr:neighbourhood']);
    }
    if (tags['addr:city']) parts.push(tags['addr:city']);
    if (tags['addr:postcode']) parts.push(tags['addr:postcode']);
    return parts.length > 0 ? parts.join(', ') : 'Address not available';
}


// ============================================================
// FILTERING
// ============================================================

/**
 * Read current filter values from the UI and apply them to allPlaces.
 * Uses jQuery selectors as required by project spec.
 */
function applyFilters() {
    const maxDist   = parseFloat($('#filter-distance').val()) || Infinity;
    const minRating = parseFloat($('#filter-rating').val()) || 0;
    const namedOnly = $('#filter-open').is(':checked');

    filteredPlaces = allPlaces.filter((place) => {
        // Distance filter (km)
        if (maxDist !== 0 && place.distance > maxDist) return false;

        // Rating filter
        if (place.rating && place.rating < minRating) return false;
        if (!place.rating && minRating > 0) return false;

        // Named-only filter (skip "Unnamed Place")
        if (namedOnly && place.name === 'Unnamed Place') return false;

        return true;
    });

    renderResults(filteredPlaces);
    updateMapMarkers(filteredPlaces);
}


// ============================================================
// RENDERING — Results Grid
// ============================================================

/**
 * Render an array of places as cards in the results grid.
 * @param {Array} places
 */
function renderResults(places) {
    const grid = document.getElementById('results-grid');
    const emptyEl = document.getElementById('empty-state');
    const errorEl = document.getElementById('error-state');

    emptyEl.classList.add('hidden');
    errorEl.classList.add('hidden');

    // Update count
    document.getElementById('results-count').textContent =
        `${places.length} place${places.length !== 1 ? 's' : ''} found`;

    if (places.length === 0) {
        grid.innerHTML = '';
        emptyEl.classList.remove('hidden');
        return;
    }

    grid.innerHTML = places.map((place, i) => buildCardHTML(place, i)).join('');

    // Attach card click listeners
    grid.querySelectorAll('.place-card').forEach((card) => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('.card-save-btn')) return;
            const placeId = card.dataset.placeId;
            const place = allPlaces.find(p => p.id == placeId) ||
                          filteredPlaces.find(p => p.id == placeId);
            if (place) showModal(place);
        });
    });

    // Attach save button listeners
    grid.querySelectorAll('.card-save-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const placeId = btn.dataset.placeId;
            toggleFavorite(placeId);
            btn.classList.toggle('saved');
            btn.textContent = btn.classList.contains('saved') ? '❤️' : '🤍';
        });
    });
}

/**
 * Build HTML string for a single place card.
 * @param {Object} place - Our normalised place object.
 * @param {number} index
 * @returns {string}
 */
function buildCardHTML(place, index) {
    const name = escapeHtml(place.name);
    const rating = place.rating ? place.rating.toFixed(1) : 'N/A';
    const distance = place.distance ? place.distance.toFixed(2) + ' km' : '—';
    const address = escapeHtml(place.address);
    const isSaved = isFavorite(place.id);
    const stars = renderStars(place.rating || 0);
    const category = escapeHtml(place.categoryLabel);
    const emoji = place.categoryEmoji || '📍';

    // Generate a themed placeholder image based on category
    const photo = getCategoryImage(place.category, place.id);

    // Extra info line
    let extraHTML = '';
    if (place.cuisine) {
        extraHTML = `<span class="card-status open">${escapeHtml(place.cuisine.split(';')[0])}</span>`;
    } else if (place.openingHours) {
        extraHTML = `<span class="card-status open">Hours: ${escapeHtml(place.openingHours.substring(0, 20))}</span>`;
    }

    return `
        <div class="place-card" data-place-id="${place.id}">
            <div class="card-img-wrapper">
                <img class="card-img" src="${photo}" alt="${name}" loading="lazy"
                     onerror="this.src='${FALLBACK_IMG}'">
                <span class="card-badge">${emoji} ${category}</span>
                <button class="card-save-btn ${isSaved ? 'saved' : ''}"
                        data-place-id="${place.id}"
                        title="Save to favorites">
                    ${isSaved ? '❤️' : '🤍'}
                </button>
            </div>
            <div class="card-body">
                <h3 class="card-name">${name}</h3>
                <p class="card-address">${address}</p>
                <div class="card-meta">
                    <span class="card-rating">
                        ${stars}
                        <span>${rating}</span>
                    </span>
                    <span class="card-distance">📍 ${distance}</span>
                    ${extraHTML}
                </div>
            </div>
        </div>
    `;
}

/**
 * Generate a styled SVG placeholder image based on category.
 * Each place gets a slightly different gradient for visual variety.
 * @param {string} category
 * @param {number} id - Place ID for color variation.
 * @returns {string} Data URI.
 */
function getCategoryImage(category, id) {
    const palettes = {
        restaurant: ['#f97316', '#ea580c'],
        cafe:       ['#a855f7', '#7c3aed'],
        gym:        ['#ef4444', '#dc2626'],
        bar:        ['#f59e0b', '#d97706'],
        park:       ['#22c55e', '#16a34a'],
        hospital:   ['#3b82f6', '#2563eb'],
        pharmacy:   ['#06b6d4', '#0891b2'],
        mall:       ['#ec4899', '#db2777'],
        search:     ['#6366f1', '#4f46e5']
    };

    const colors = palettes[category] || palettes.search;
    const catInfo = CATEGORY_MAP[category] || { emoji: '🔍' };
    const emoji = catInfo.emoji || '📍';

    // Offset hue slightly per place for variety
    const hueShift = (id % 30) * 3;

    return 'data:image/svg+xml,' + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">` +
        `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
        `<stop offset="0%" stop-color="${colors[0]}"/>` +
        `<stop offset="100%" stop-color="${colors[1]}"/>` +
        `</linearGradient></defs>` +
        `<rect width="400" height="200" fill="url(#g)" opacity="0.85"/>` +
        `<rect x="0" y="0" width="400" height="200" fill="white" opacity="0.05"/>` +
        `<text x="50%" y="45%" font-size="56" text-anchor="middle" dominant-baseline="middle">${emoji}</text>` +
        `<text x="50%" y="75%" font-family="Inter,sans-serif" font-size="16" fill="white" ` +
        `text-anchor="middle" opacity="0.9">${escapeHtml(catInfo.label || 'Place')}</text>` +
        `</svg>`
    );
}

/**
 * Generate star HTML from a numeric rating (0–5).
 * @param {number} rating
 * @returns {string}
 */
function renderStars(rating) {
    let html = '<span class="card-rating-bar">';
    for (let i = 1; i <= 5; i++) {
        html += `<span class="star ${i <= Math.round(rating) ? 'filled' : ''}">★</span>`;
    }
    html += '</span>';
    return html;
}


// ============================================================
// MAP MARKERS — Leaflet
// ============================================================

/**
 * Clear existing markers and add new ones for the given places.
 * @param {Array} places
 */
function updateMapMarkers(places) {
    // Clear all existing place markers
    markersLayer.clearLayers();

    places.forEach((place) => {
        // Custom coloured marker
        const markerIcon = L.divIcon({
            className: 'place-marker-icon',
            html: `<div class="marker-pin">${place.categoryEmoji || '📍'}</div>`,
            iconSize: [36, 36],
            iconAnchor: [18, 36],
            popupAnchor: [0, -36]
        });

        const marker = L.marker([place.lat, place.lng], { icon: markerIcon })
            .addTo(markersLayer);

        // Popup content
        const popupHTML = `
            <div style="font-family:Inter,sans-serif;min-width:180px;">
                <h4 style="margin:0 0 4px;font-size:14px;font-weight:700;">${escapeHtml(place.name)}</h4>
                <p style="margin:0;font-size:12px;color:#6b7280;">
                    ⭐ ${place.rating ? place.rating.toFixed(1) : 'N/A'}
                    &nbsp;|&nbsp; 📍 ${place.distance ? place.distance.toFixed(1) + ' km' : '—'}
                </p>
                ${place.cuisine ? `<p style="margin:4px 0 0;font-size:11px;color:#8b5cf6;">🍽️ ${escapeHtml(place.cuisine)}</p>` : ''}
            </div>
        `;

        marker.bindPopup(popupHTML);
    });

    // Fit map bounds to show all markers (if any)
    if (places.length > 0 && userLocation) {
        const allCoords = places.map(p => [p.lat, p.lng]);
        allCoords.push([userLocation.lat, userLocation.lng]);
        map.fitBounds(allCoords, { padding: [40, 40], maxZoom: 15 });
    }
}


// ============================================================
// DETAIL MODAL
// ============================================================

/**
 * Show detail modal for a specific place.
 * @param {Object} place
 */
function showModal(place) {
    const overlay = document.getElementById('modal-overlay');
    const photo = getCategoryImage(place.category, place.id);

    document.getElementById('modal-img').style.backgroundImage = `url('${photo}')`;
    document.getElementById('modal-title').textContent = place.name;
    document.getElementById('modal-rating').textContent = `⭐ ${place.rating ? place.rating.toFixed(1) : 'N/A'}`;
    document.getElementById('modal-distance').textContent = `📍 ${place.distance ? place.distance.toFixed(2) + ' km' : '—'}`;
    document.getElementById('modal-status').textContent = `${place.categoryEmoji} ${place.categoryLabel}`;
    document.getElementById('modal-address').textContent = place.address || 'Address not available';

    // Directions link — opens OpenStreetMap directions
    const dirUrl = `https://www.openstreetmap.org/directions?from=${userLocation.lat},${userLocation.lng}&to=${place.lat},${place.lng}`;
    document.getElementById('modal-directions-btn').href = dirUrl;

    // Save button
    const saveBtn = document.getElementById('modal-save-btn');
    const saved = isFavorite(place.id);
    saveBtn.textContent = saved ? '💔 Remove from Favorites' : '❤️ Save to Favorites';
    saveBtn.classList.toggle('saved', saved);
    saveBtn.onclick = () => {
        toggleFavorite(place.id, place);
        const nowSaved = isFavorite(place.id);
        saveBtn.textContent = nowSaved ? '💔 Remove from Favorites' : '❤️ Save to Favorites';
        saveBtn.classList.toggle('saved', nowSaved);
        // Update card button too
        const cardBtn = document.querySelector(`.card-save-btn[data-place-id="${place.id}"]`);
        if (cardBtn) {
            cardBtn.classList.toggle('saved', nowSaved);
            cardBtn.textContent = nowSaved ? '❤️' : '🤍';
        }
    };

    overlay.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
}

/**
 * Close the detail modal.
 */
function closeModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    document.body.style.overflow = '';
}


// ============================================================
// FAVORITES — localStorage CRUD
// ============================================================

/**
 * Get all favorites from localStorage.
 * @returns {Object[]}
 */
function getFavorites() {
    try {
        return JSON.parse(localStorage.getItem('nearbyspot_favorites')) || [];
    } catch {
        return [];
    }
}

/**
 * Save favorites array to localStorage.
 * @param {Object[]} favs
 */
function saveFavorites(favs) {
    localStorage.setItem('nearbyspot_favorites', JSON.stringify(favs));
    updateFavBadge();
}

/**
 * Check if a place is in favorites.
 * @param {string|number} placeId
 * @returns {boolean}
 */
function isFavorite(placeId) {
    return getFavorites().some(f => f.id == placeId);
}

/**
 * Toggle a place in/out of favorites.
 * @param {string|number} placeId
 * @param {Object} [placeData]
 */
function toggleFavorite(placeId, placeData) {
    let favs = getFavorites();
    const idx = favs.findIndex(f => f.id == placeId);

    if (idx > -1) {
        favs.splice(idx, 1);
        showToast('Removed from favorites', 'info');
    } else {
        const place = placeData ||
            allPlaces.find(p => p.id == placeId) ||
            filteredPlaces.find(p => p.id == placeId);
        if (place) {
            favs.push({
                id: place.id,
                name: place.name,
                rating: place.rating,
                address: place.address,
                distance: place.distance,
                lat: place.lat,
                lng: place.lng,
                category: place.category,
                categoryLabel: place.categoryLabel,
                categoryEmoji: place.categoryEmoji,
                cuisine: place.cuisine,
                openingHours: place.openingHours
            });
            showToast(`${place.name} saved! ❤️`, 'success');
        }
    }

    saveFavorites(favs);
}

/**
 * Update the favorites badge count in the navbar.
 */
function updateFavBadge() {
    const count = getFavorites().length;
    const badge = document.getElementById('fav-badge');
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-flex' : 'none';

    badge.classList.remove('bump');
    void badge.offsetWidth;
    badge.classList.add('bump');
}

/**
 * Render the favorites view.
 */
function renderFavorites() {
    const grid = document.getElementById('favorites-grid');
    const emptyEl = document.getElementById('favorites-empty');
    const clearBtn = document.getElementById('clear-favs-btn');
    const favs = getFavorites();

    if (favs.length === 0) {
        grid.innerHTML = '';
        emptyEl.classList.remove('hidden');
        clearBtn.classList.add('hidden');
        return;
    }

    emptyEl.classList.add('hidden');
    clearBtn.classList.remove('hidden');

    grid.innerHTML = favs.map((fav) => {
        const stars = renderStars(fav.rating || 0);
        const photo = getCategoryImage(fav.category || 'search', fav.id);
        return `
            <div class="place-card" data-fav-id="${fav.id}">
                <div class="card-img-wrapper">
                    <img class="card-img" src="${photo}" alt="${escapeHtml(fav.name)}" loading="lazy"
                         onerror="this.src='${FALLBACK_IMG}'">
                    <button class="card-save-btn saved" data-remove-fav="${fav.id}" title="Remove">❤️</button>
                </div>
                <div class="card-body">
                    <h3 class="card-name">${escapeHtml(fav.name)}</h3>
                    <p class="card-address">${escapeHtml(fav.address || '')}</p>
                    <div class="card-meta">
                        <span class="card-rating">${stars} <span>${fav.rating ? fav.rating.toFixed(1) : 'N/A'}</span></span>
                        <span class="card-distance">📍 ${fav.distance ? fav.distance.toFixed(2) + ' km' : '—'}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    // Remove favorite buttons
    grid.querySelectorAll('[data-remove-fav]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFavorite(btn.dataset.removeFav);
            renderFavorites();
        });
    });
}


// ============================================================
// HAVERSINE DISTANCE
// ============================================================

/**
 * Calculate distance (km) between two lat/lng points using Haversine formula.
 * @param {number} lat1
 * @param {number} lng1
 * @param {number} lat2
 * @param {number} lng2
 * @returns {number} Distance in kilometres.
 */
function haversineDistance(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLng / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

/**
 * Convert degrees to radians.
 * @param {number} deg
 * @returns {number}
 */
function toRad(deg) {
    return deg * (Math.PI / 180);
}


// ============================================================
// UI HELPERS
// ============================================================

function showSkeletons() {
    document.getElementById('skeleton-grid').classList.remove('hidden');
    document.getElementById('results-grid').innerHTML = '';
    document.getElementById('empty-state').classList.add('hidden');
    document.getElementById('error-state').classList.add('hidden');
}

function hideSkeletons() {
    document.getElementById('skeleton-grid').classList.add('hidden');
}

function showEmpty() {
    document.getElementById('empty-state').classList.remove('hidden');
}

function showError(title, message) {
    hideSkeletons();
    document.getElementById('results-grid').innerHTML = '';
    document.getElementById('error-state').classList.remove('hidden');
    document.getElementById('error-title').textContent = title;
    document.getElementById('error-message').textContent = message;
}

/**
 * Show a toast notification.
 * @param {string} message
 * @param {'success'|'error'|'info'} type
 */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    toast.innerHTML = `<span>${icons[type] || ''}</span><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('leaving');
        toast.addEventListener('animationend', () => toast.remove());
    }, 3000);
}

/**
 * Escape HTML entities to prevent XSS.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}


// ============================================================
// DARK MODE / THEME
// ============================================================

function loadTheme() {
    const saved = localStorage.getItem('nearbyspot_theme') || 'light';
    applyTheme(saved);
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.getElementById('theme-icon').textContent = theme === 'dark' ? '☀️' : '🌙';
    localStorage.setItem('nearbyspot_theme', theme);

    // Update map tiles for the new theme
    if (map) applyMapTiles();
}

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
}


// ============================================================
// VIEW SWITCHING (Explore ↔ Favorites)
// ============================================================

function switchView(view) {
    const exploreView = document.getElementById('explore-view');
    const favsView = document.getElementById('favorites-view');
    const filtersBar = document.getElementById('filters-bar');

    if (view === 'favorites') {
        exploreView.classList.add('hidden');
        filtersBar.classList.add('hidden');
        favsView.classList.remove('hidden');
        renderFavorites();
    } else {
        favsView.classList.add('hidden');
        filtersBar.classList.remove('hidden');
        exploreView.classList.remove('hidden');
    }

    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    document.querySelector(`.nav-link[data-view="${view}"]`).classList.add('active');
}


// ============================================================
// EVENT BINDING
// ============================================================

function bindEvents() {

    // --- Navigation ---
    $('.nav-link').on('click', function (e) {
        e.preventDefault();
        const view = $(this).data('view');
        if (view) switchView(view);
    });

    // --- Theme toggle ---
    $('#theme-toggle').on('click', toggleTheme);

    // --- Search ---
    $('#search-btn').on('click', function () {
        const query = $('#search-input').val().trim();
        if (query) {
            $('.pill').removeClass('active');
            searchByQuery(query);
        }
    });

    $('#search-input').on('keypress', function (e) {
        if (e.key === 'Enter') {
            $('#search-btn').trigger('click');
        }
    });

    // --- Category pills ---
    $('.pill').on('click', function () {
        $('.pill').removeClass('active');
        $(this).addClass('active');
        currentCategory = $(this).data('category');
        $('#search-input').val('');
        searchNearby(currentCategory);
    });

    // --- Filters ---
    $('#filter-distance, #filter-rating').on('change', function () {
        applyFilters();
    });

    $('#filter-open').on('change', function () {
        applyFilters();
    });

    $('#filter-reset').on('click', function () {
        $('#filter-distance').val('2');
        $('#filter-rating').val('0');
        $('#filter-open').prop('checked', false);
        applyFilters();
    });

    // --- Re-centre map ---
    $('#recenter-btn').on('click', function () {
        if (userLocation && map) {
            map.setView([userLocation.lat, userLocation.lng], 14);
        }
    });

    // --- Modal close ---
    $('#modal-close').on('click', closeModal);
    $('#modal-overlay').on('click', function (e) {
        if (e.target === this) closeModal();
    });
    $(document).on('keydown', function (e) {
        if (e.key === 'Escape') closeModal();
    });

    // --- Location prompt buttons ---
    $('#prompt-allow-btn').on('click', function () {
        $('#location-prompt').addClass('hidden');
        getUserLocation();
    });

    $('#prompt-manual-btn').on('click', function () {
        const coordStr = prompt('Enter coordinates as "latitude, longitude":\nExample: 19.0741, 72.9833');
        if (coordStr) {
            const parts = coordStr.split(',').map(s => parseFloat(s.trim()));
            if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
                userLocation = { lat: parts[0], lng: parts[1] };
                map.setView([userLocation.lat, userLocation.lng], 14);
                addUserMarker();
                searchNearby(currentCategory);
                $('#location-prompt').addClass('hidden');
            } else {
                showToast('Invalid coordinates. Use "lat, lng" format.', 'error');
            }
        }
    });

    // --- Retry button ---
    $('#retry-btn').on('click', function () {
        if (userLocation) {
            searchNearby(currentCategory);
        } else {
            getUserLocation();
        }
    });

    // --- Favorites: clear all ---
    $('#clear-favs-btn').on('click', function () {
        if (confirm('Remove all saved places?')) {
            saveFavorites([]);
            renderFavorites();
            showToast('All favorites cleared', 'info');
        }
    });

    // --- Go explore ---
    $('#go-explore-btn').on('click', function () {
        switchView('explore');
    });

    // --- Navbar scroll effect ---
    $(window).on('scroll', function () {
        $('#navbar').toggleClass('scrolled', $(window).scrollTop() > 10);
    });
}
