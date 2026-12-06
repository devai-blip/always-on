import { Redirect } from 'expo-router';

/** Unknown address (for example the app opened from a local .html file): start at home. */
export default function NotFound() {
  return <Redirect href="/" />;
}
