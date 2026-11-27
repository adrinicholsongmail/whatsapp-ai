import { Client } from "@googlemaps/google-maps-services-js";

const googleMaps = new Client({});

export async function parseLocationFromWhatsApp(req) {
  const lat = req.body.Latitude;
  const lng = req.body.Longitude;

  if (!lat || !lng) return null;

  try {
    const res = await googleMaps.reverseGeocode({
      params: {
        latlng: `${lat},${lng}`,
        key: process.env.GOOGLE_MAPS_API_KEY
      }
    });

    const result = res.data.results[0];

    return {
      address: result.formatted_address,
      lat,
      lng
    };
  } catch {
    return {
      address: `${lat},${lng}`,
      lat,
      lng
    };
  }
}