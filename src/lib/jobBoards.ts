// The parts of each job board's reply that the app reads.

export interface JoobleJob {
  id?: string | number;
  title?: string;
  company?: string;
  location?: string;
  salary?: string;
  snippet?: string;
  link?: string;
}

export interface MuseJob {
  id?: string | number;
  name?: string;
  contents?: string;
  company?: { name?: string };
  locations?: { name?: string }[];
  refs?: { landing_page?: string };
}
