const NodeHelper = require("node_helper");
const Log = require("logger");
const { fetch } = require("undici");
const GtfsRealtimeBindings = require("gtfs-realtime-bindings");

const FEED_URL = "https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb";

module.exports = NodeHelper.create({
	start () {
		Log.log(`Starting node helper for: ${this.name}`);
		this.config = null;
		this.timer = null;
		this.lastData = null;
		this.etag = null;
		this.departures = null; // cached absolute departure times, re-timed each tick
	},

	stop () {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "CONFIG") {
			if (!this.config) {
				this.config = payload;
				this.fetchArrivals();
			} else if (this.lastData) {
				this.sendSocketNotification("TRANSIT_DATA", this.lastData);
			}
		}
	},

	async fetchArrivals () {
		try {

			/*
			 * The feed covers the whole city (~365 KB) and we keep only a handful of
			 * arrivals, so ask whether it changed before pulling it down again. Halifax
			 * serves an ETag and honours If-None-Match with a 304. On 304 we skip both
			 * the download and the protobuf decode and re-time the cached departures,
			 * which still need recomputing because "minutes away" shrinks with the clock.
			 */
			const response = await fetch(FEED_URL, {
				headers: this.etag ? { "If-None-Match": this.etag } : {}
			});

			if (response.status === 304 && this.departures) {
				Log.log("Transit: feed unchanged (304), re-timing cached departures");
			} else {
				if (!response.ok) {
					throw new Error(`HTTP ${response.status}`);
				}
				this.etag = response.headers.get("etag");
				const buffer = Buffer.from(await response.arrayBuffer());
				this.departures = this.extractDepartures(buffer);
			}

			this.publish(this.departures);
		} catch (err) {
			Log.error("Transit: fetch/parse error:", err.message);
			this.sendSocketNotification("TRANSIT_DATA", { arrivals: [] });
		}

		this.scheduleNext();
	},

	// Decode the feed down to the routes/stop we care about, keeping absolute times.
	extractDepartures (buffer) {
		const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buffer);
		const departures = [];

		for (const entity of feed.entity) {
			const tripUpdate = entity.tripUpdate;
			if (!tripUpdate) continue;

			const routeId = tripUpdate.trip && tripUpdate.trip.routeId;
			if (!routeId || !this.config.routes.includes(routeId)) continue;

			for (const stu of tripUpdate.stopTimeUpdate) {
				if (stu.stopId !== this.config.stopId) continue;

				const departureTime = stu.departure && stu.departure.time
					? Number(stu.departure.time)
					: stu.arrival && stu.arrival.time
						? Number(stu.arrival.time)
						: null;

				if (departureTime === null) continue;

				departures.push({ route: routeId, departureTime });
				break; // only first matching stop per trip
			}
		}

		return departures;
	},

	// Turn absolute departure times into the countdown the browser renders.
	publish (departures) {
		const now = Date.now() / 1000;

		const arrivals = departures
			.map(({ route, departureTime }) => ({
				route,
				minutesAway: Math.round((departureTime - now) / 60),
				arrivalTime: new Date(departureTime * 1000).toLocaleString("en-CA", {
					timeZone: "America/Halifax",
					hour: "numeric",
					minute: "2-digit",
					hour12: true
				})
			}))
			.filter((a) => a.minutesAway >= 0)
			.sort((a, b) => a.minutesAway - b.minutesAway)
			.slice(0, this.config.maxArrivals);

		this.lastData = { arrivals };
		this.sendSocketNotification("TRANSIT_DATA", this.lastData);
		Log.log(`Transit: sent ${arrivals.length} arrivals`);
	},

	scheduleNext () {
		this.timer = setTimeout(() => this.fetchArrivals(), this.config.updateInterval);
	}
});
