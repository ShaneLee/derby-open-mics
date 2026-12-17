document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('events-container');
    const mapContainer = document.getElementById('map-view');
    const mapButton = document.getElementById('toggleMapView');
    const dateFilter = document.getElementById('dateFilter');
    const rangeButtons = document.querySelectorAll('[data-range]');
    const resultCount = document.getElementById('result-count');

    if (typeof eventsData === 'undefined' || eventsData.length === 0) {
        container.innerHTML = '<p class="empty">No event data available.</p>';
        return;
    }

    let range = 'all'; // 'all', 'today', 'week' or 'date' (uses the date input)
    let isMapView = false;
    let map = null;
    let markers = null;

    // --- Formatting ---

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

    // Local calendar date as YYYY-MM-DD, offset by a number of days
    const localDate = (offset = 0) => {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    const datePart = (date, options) =>
        new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', options);

    // '19:30:00' -> '7:30pm'
    const formatTime = (time) => {
        const [hours, minutes] = time.split(':').map(Number);
        if (hours === 0 && minutes === 0) return 'midnight';
        const mins = minutes ? `:${String(minutes).padStart(2, '0')}` : '';
        return `${hours % 12 || 12}${mins}${hours < 12 ? 'am' : 'pm'}`;
    };

    // The API uses a midnight start to mean "unknown"; a midnight end is real
    const eventTimes = (event) => {
        if (!event.startTime || event.startTime === '00:00:00') return { start: 'Time TBC', end: '' };
        return {
            start: formatTime(event.startTime),
            end: event.endTime ? formatTime(event.endTime) : ''
        };
    };

    // Every listing is an open mic, so the venue name is enough
    const venueName = (event) => event.name.replace(/\s+Open Mic( Night)?$/i, '');

    // Keep the two halves of a postcode on the same line
    const addressHtml = (event) =>
        escapeHtml(event.location.address).replace(/ (\d[A-Z]{2})$/i, '&nbsp;$1');

    const statusLabel = (event) => {
        if (event.status === 'CANCELLED') return '<p class="cancelled-label">Cancelled</p>';
        if (event.status === 'INACTIVE') return '<p class="cancelled-label">Not currently running</p>';
        return '';
    };

    const isLink = (notes) => /^https?:\/\//i.test(notes || '');

    const linksHtml = (event) => {
        const links = [];
        const name = escapeHtml(venueName(event));
        if (event.location?.address) {
            const query = encodeURIComponent(`${venueName(event)}, ${event.location.address}`);
            links.push(`<a href="https://www.google.com/maps/search/?api=1&amp;query=${query}" target="_blank" rel="noopener" aria-label="Directions to ${name}">Directions</a>`);
        }
        if (isLink(event.notes)) {
            links.push(`<a href="${escapeHtml(event.notes)}" target="_blank" rel="noopener" aria-label="More info about ${name}">More info</a>`);
        }
        return links.join(' ');
    };

    // --- List ---

    const eventHtml = (event) => {
        const { start, end } = eventTimes(event);
        const status = statusLabel(event);
        return `
            <li class="event${status ? ' cancelled' : ''}">
                <div class="time">${start}${end ? ` <span class="until">until ${end}</span>` : ''}</div>
                <div>
                    <h3>${escapeHtml(venueName(event))}</h3>
                    ${status}
                    ${event.location?.address ? `<p class="address">${addressHtml(event)}</p>` : ''}
                    ${event.notes && !isLink(event.notes) ? `<p>${escapeHtml(event.notes)}</p>` : ''}
                </div>
                <div class="links">${linksHtml(event)}</div>
            </li>`;
    };

    const dayHtml = (date, events) => {
        const when = { [localDate()]: 'Today', [localDate(1)]: 'Tomorrow' }[date];
        return `
            <section class="day">
                <h2>
                    <span class="number">${datePart(date, { day: 'numeric' })}</span>
                    ${datePart(date, { weekday: 'long' })}
                    <span class="month">${datePart(date, { month: 'long', year: 'numeric' })}</span>
                    ${when ? `<span class="when">${when}</span>` : ''}
                </h2>
                <ul>${events.map(eventHtml).join('')}</ul>
            </section>`;
    };

    const renderList = (events) => {
        const days = new Map();
        events.forEach((event) => {
            if (!days.has(event.date)) days.set(event.date, []);
            days.get(event.date).push(event);
        });
        container.innerHTML = [...days].map(([date, list]) => dayHtml(date, list)).join('');
    };

    // --- Map ---

    const initMap = () => {
        map = L.map(mapContainer).setView([52.9225301, -1.4746186], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap contributors',
            maxZoom: 19
        }).addTo(map);
        markers = L.featureGroup().addTo(map);
    };

    // One pin per venue, showing its next date within the current filter
    const renderMap = (events) => {
        if (typeof L === 'undefined') {
            mapContainer.innerHTML = '<p class="empty">The map could not be loaded.</p>';
            return;
        }
        if (!map) initMap();
        map.invalidateSize();
        markers.clearLayers();

        const venues = new Map();
        events.forEach((event) => {
            if (event.location?.lat && event.location?.lng && !venues.has(event.name)) {
                venues.set(event.name, event);
            }
        });

        venues.forEach((event) => {
            const { start, end } = eventTimes(event);
            const date = datePart(event.date, { weekday: 'long', day: 'numeric', month: 'long' });
            L.marker([Number(event.location.lat), Number(event.location.lng)], {
                title: venueName(event),
                alt: venueName(event),
                icon: L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [28, 28], iconAnchor: [14, 34], popupAnchor: [0, -32] })
            }).bindPopup(`
                <h3>${escapeHtml(venueName(event))}</h3>
                ${statusLabel(event)}
                <p>${date}<br>${start}${end ? ` until ${end}` : ''}</p>
                ${event.location.address ? `<p>${addressHtml(event)}</p>` : ''}
                <p>${linksHtml(event)}</p>
            `).addTo(markers);
        });

        if (venues.size) map.fitBounds(markers.getBounds(), { padding: [50, 50], maxZoom: 14 });
    };

    // --- Filtering ---

    const filteredEvents = () => {
        const today = localDate();
        const tests = {
            all: (event) => event.date >= today,
            today: (event) => event.date === today,
            week: (event) => event.date >= today && event.date < localDate(7),
            date: (event) => event.date === dateFilter.value
        };
        return eventsData
            .filter(tests[range])
            .sort((a, b) => `${a.date}${a.startTime || ''}`.localeCompare(`${b.date}${b.startTime || ''}`));
    };

    const emptyMessage = () => {
        if (range === 'today') return 'No open mics today. Try the next 7 days.';
        if (range === 'date') {
            return `No open mics listed for ${datePart(dateFilter.value, { weekday: 'long', day: 'numeric', month: 'long' })}.`;
        }
        return 'No upcoming open mics listed.';
    };

    const update = () => {
        const events = filteredEvents();
        const showMap = isMapView && events.length > 0;

        rangeButtons.forEach((button) => button.setAttribute('aria-pressed', button.dataset.range === range));
        dateFilter.classList.toggle('active', range === 'date');
        mapButton.setAttribute('aria-pressed', isMapView);
        mapContainer.hidden = !showMap;
        container.hidden = showMap;
        resultCount.textContent = `${events.length} open mic${events.length === 1 ? '' : 's'} shown`;

        if (showMap) {
            renderMap(events);
        } else if (events.length) {
            renderList(events);
        } else {
            container.innerHTML = `<p class="empty">${emptyMessage()}</p>`;
        }
    };

    rangeButtons.forEach((button) => button.addEventListener('click', () => {
        range = button.dataset.range;
        dateFilter.value = '';
        update();
    }));

    dateFilter.addEventListener('change', () => {
        range = dateFilter.value ? 'date' : 'all';
        update();
    });

    mapButton.addEventListener('click', () => {
        isMapView = !isMapView;
        update();
    });

    dateFilter.value = '';
    dateFilter.min = localDate();
    update();
});
