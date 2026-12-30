import React, { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import Constants from 'expo-constants';
import MapView, { Marker } from 'react-native-maps';
import { createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { auth, firebaseConfigurationError } from './firebase';
import {
  SafeAreaView, View, Text, TextInput, Pressable, FlatList, Share,
  ActivityIndicator, Alert, StyleSheet, ScrollView, Linking, Platform, Image, KeyboardAvoidingView
} from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const API = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';

type Trip = {
  trip_id: string;
  name: string;
  destination_name: string;
  status: string;
  route_mode: string;
};

type DestinationSuggestion = { display_name: string; lat: string; lon: string };
type StopProposal = {
  proposal_id: string;
  title: string;
  category: string;
  display_name: string;
  yes_count: number;
  no_count: number;
  my_vote: 'yes' | 'no' | null;
  can_delete: boolean;
};
type TripPlan = { plan_id: string; title: string; details: string | null; display_name: string; can_delete: boolean };
type PackingItem = { packing_item_id: string; title: string; quantity: number; is_packed: boolean; assigned_user_id: string | null; assigned_to: string | null; can_delete: boolean };
type TripPreference = { user_id: string; display_name: string; travel_group: string; pace: string; interests: string[]; food_preferences: string | null; budget: string };
type PlaceSuggestion = { place_id: string; name: string; address: string; type: string; rating: number | null; maps_url: string | null; drive_miles?: number; drive_minutes?: number; detour_miles?: number; detour_minutes?: number };
type SuggestionsResult = { ready: boolean; reason?: string; yes_votes?: number; required_yes?: number; votes_received?: number; member_count: number; preferences_received?: number; places: PlaceSuggestion[] };
type TripPoll = { poll_id: string; question: string; category: string; display_name: string; my_option_id: string | null; can_delete: boolean; options: { option_id: string; label: string; vote_count: number }[] };
type TripPhoto = { photo_id: string; caption: string | null; content_type: string; display_name: string; created_at: string; album_id: string | null; can_delete: boolean; url: string | null; reactions: { emoji: string; count: number }[]; my_reaction: string | null };
type TripAlbum = { album_id: string; name: string; display_name: string; can_delete: boolean; photo_count: number; cover_url: string | null };
type VehicleDistance = { from_vehicle_id: string; from_vehicle_name: string; to_vehicle_id: string; to_vehicle_name: string; distance_miles: number; duration_minutes: number };
type Coordination = { check_ins: { check_in_id: string; kind: string; display_name: string; created_at: string }[]; meetup: { meetup_id: string; name: string; latitude: number; longitude: number; can_update: boolean; my_status: string | null; statuses: { display_name: string; status: string }[] } | null };
type GiphyMedia = { id: string; title: string; preview_url: string; media_url: string };
const CHAT_EMOJIS = ['😀', '😂', '😍', '🥳', '😎', '🤩', '😋', '🤗', '🙌', '👍', '👎', '👏', '🙏', '❤️', '🔥', '🎉', '🚗', '🗺️', '🏖️', '🍔', '🍕', '☕', '⛽', '📍', '✅', '⏰', '👀', '💯', '🤝', '😅'];

export default function App() {
  if (firebaseConfigurationError) return <ConfigurationError message={firebaseConfigurationError} />;
  return <RoadSyncApp />;
}

function RoadSyncApp() {
  const [screen, setScreen] = useState<'home'|'create'|'trip'|'invite'>('home');
  const [activeTripTab, setActiveTripTab] = useState<'overview'|'stops'|'suggestions'|'chat'|'plans'|'memories'>('overview');
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [displayName, setDisplayName] = useState('VamoMates User');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selectedTrip, setSelectedTrip] = useState<any>(null);
  const [tripName, setTripName] = useState('Weekend Road Trip');
  const [destination, setDestination] = useState('New York');
  const [destinationSuggestions, setDestinationSuggestions] = useState<DestinationSuggestion[]>([]);
  const [lat, setLat] = useState('40.7128');
  const [lng, setLng] = useState('-74.0060');
  const [loading, setLoading] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [messageBody, setMessageBody] = useState('');
  const [sendingChatAttachment, setSendingChatAttachment] = useState(false);
  const [chatAttachmentPickerOpen, setChatAttachmentPickerOpen] = useState(false);
  const [chatMediaTab, setChatMediaTab] = useState<'emoji' | 'gif' | 'meme'>('emoji');
  const [chatMediaSearch, setChatMediaSearch] = useState('');
  const [giphyMedia, setGiphyMedia] = useState<GiphyMedia[]>([]);
  const [loadingGiphyMedia, setLoadingGiphyMedia] = useState(false);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [tripPhotos, setTripPhotos] = useState<TripPhoto[]>([]);
  const [tripAlbums, setTripAlbums] = useState<TripAlbum[]>([]);
  const [albumName, setAlbumName] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState('');
  const [photoScope, setPhotoScope] = useState<'all' | 'mine'>('all');
  const [photoCaption, setPhotoCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [stopProposals, setStopProposals] = useState<StopProposal[]>([]);
  const [stopTitle, setStopTitle] = useState('');
  const [stopCategory, setStopCategory] = useState('food');
  const [plansTab, setPlansTab] = useState<'itinerary' | 'packing'>('itinerary');
  const [plans, setPlans] = useState<TripPlan[]>([]);
  const [planTitle, setPlanTitle] = useState('');
  const [planDetails, setPlanDetails] = useState('');
  const [packingItems, setPackingItems] = useState<PackingItem[]>([]);
  const [packingTitle, setPackingTitle] = useState('');
  const [packingAssigneeId, setPackingAssigneeId] = useState('');
  const [packingPersonFilter, setPackingPersonFilter] = useState('all');
  const [packingStatusFilter, setPackingStatusFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [tripPreferences, setTripPreferences] = useState<TripPreference[]>([]);
  const [travelGroup, setTravelGroup] = useState('friends');
  const [travelPace, setTravelPace] = useState('balanced');
  const [interests, setInterests] = useState<string[]>([]);
  const [foodPreferences, setFoodPreferences] = useState('');
  const [travelBudget, setTravelBudget] = useState('flexible');
  const [suggestions, setSuggestions] = useState<SuggestionsResult | null>(null);
  const [smartRequest, setSmartRequest] = useState('');
  const [smartFilters, setSmartFilters] = useState<string[]>([]);
  const [polls, setPolls] = useState<TripPoll[]>([]);
  const [pollQuestion, setPollQuestion] = useState('Which cuisine should we choose?');
  const [pollOptions, setPollOptions] = useState('');
  const [pollCategory, setPollCategory] = useState('cuisine');
  const [pollSearch, setPollSearch] = useState('');
  const [pollPlaceSuggestions, setPollPlaceSuggestions] = useState<PlaceSuggestion[]>([]);
  const [selectedPollPlaces, setSelectedPollPlaces] = useState<PlaceSuggestion[]>([]);
  const [searchingPollPlaces, setSearchingPollPlaces] = useState(false);
  const [liveDistances, setLiveDistances] = useState<VehicleDistance[]>([]);
  const [liveDistanceMessage, setLiveDistanceMessage] = useState('');
  const [coordination, setCoordination] = useState<Coordination | null>(null);
  const [meetupName, setMeetupName] = useState('');
  const [currentLocation, setCurrentLocation] = useState<Location.LocationObjectCoords | null>(null);
  const [isSharingLocation, setIsSharingLocation] = useState(false);
  const locationSubscription = useRef<Location.LocationSubscription | null>(null);
  const mapRef = useRef<MapView | null>(null);
  const fittedMapTripId = useRef<string | null>(null);
  const autoStartedLocationKey = useRef<string | null>(null);
  const seenMessageIds = useRef(new Set<string>());
  const hasLoadedMessages = useRef(false);
  const filteredPackingItems = packingItems.filter((item) =>
    (packingPersonFilter === 'all' || (packingPersonFilter === 'unassigned' ? !item.assigned_user_id : item.assigned_user_id === packingPersonFilter)) &&
    (packingStatusFilter === 'all' || (packingStatusFilter === 'done' ? item.is_packed : !item.is_packed))
  );
  const packingGroups = [
    { id: 'unassigned', name: 'Anyone', items: filteredPackingItems.filter((item) => !item.assigned_user_id) },
    ...((selectedTrip?.members || []).map((member: any) => ({ id: member.user_id, name: member.display_name, items: filteredPackingItems.filter((item) => item.assigned_user_id === member.user_id) }))),
  ].filter((group) => group.items.length);

  async function request(path: string, method = 'GET', body?: unknown) {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) throw new Error('Your sign-in session has expired. Please sign in again.');
    const token = await firebaseUser.getIdToken();
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'Request failed');
    return data;
  }

  async function bootstrap(createAccount: boolean) {
    setLoading(true);
    try {
      let credential;
      credential = createAccount
        ? await createUserWithEmailAndPassword(auth, email.trim(), password)
        : await signInWithEmailAndPassword(auth, email.trim(), password);
      await bootstrapFirebaseUser(credential.user, displayName);
    } catch (e: any) {
      Alert.alert('Setup error', e.message);
    } finally {
      setLoading(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) {
      Alert.alert('Enter your email', 'Enter the email address for your VamoMates account first.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      Alert.alert('Check your email', 'We sent a password reset link if an account exists for that email.');
    } catch (error: any) {
      Alert.alert('Could not reset password', error.message);
    } finally {
      setLoading(false);
    }
  }

  async function bootstrapFirebaseUser(firebaseUser: any, fallbackName: string) {
    const token = await firebaseUser.getIdToken();
    const response = await fetch(`${API}/v1/users/firebase-bootstrap`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ display_name: firebaseUser.displayName || fallbackName || firebaseUser.email.split('@')[0] }) });
    const user = await response.json();
    if (!response.ok) throw new Error(user.detail || 'Sign-in failed');
    setUserId(user.user_id);
    setDisplayName(user.display_name);
  }

  async function updateDisplayName() {
    if (!displayName.trim()) {
      Alert.alert('Enter your name', 'Your name helps trip members know who is travelling with them.');
      return;
    }
    try {
      const user = await request('/v1/users/me', 'PATCH', { display_name: displayName.trim() });
      setDisplayName(user.display_name);
      setSelectedTrip((trip: any) => trip ? {
        ...trip,
        members: trip.members.map((member: any) => member.user_id === userId ? { ...member, display_name: user.display_name } : member),
      } : trip);
      Alert.alert('Name saved', 'Your trip member name has been updated.');
    } catch (error: any) { Alert.alert('Could not save name', error.message); }
  }

  async function registerPushToken() {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId || Platform.OS === 'web') return;
    try {
      const existingPermission = await Notifications.getPermissionsAsync();
      const permission = existingPermission.status === 'granted'
        ? existingPermission
        : await Notifications.requestPermissionsAsync();
      if (permission.status !== 'granted') return;
      const token = await Notifications.getExpoPushTokenAsync({ projectId });
      await request('/v1/users/me/push-token', 'PUT', { token: token.data, platform: Platform.OS });
    } catch {}
  }

  async function loadTrips() {
    if (!userId) return;
    setLoading(true);
    try {
      setTrips(await request('/v1/trips'));
    } catch (e: any) {
      Alert.alert('Could not load trips', e.message);
    } finally {
      setLoading(false);
    }
  }

  async function createTrip() {
    setLoading(true);
    try {
      const trip = await request('/v1/trips', 'POST', {
        name: tripName,
        destination: {
          name: destination,
          latitude: Number(lat),
          longitude: Number(lng)
        },
        route_mode: 'flexible',
        max_vehicles: 5
      });
      await loadTrip(trip.trip_id);
    } catch (e: any) {
      Alert.alert('Could not create trip', e.message);
    } finally {
      setLoading(false);
    }
  }

  async function lookUpDestination() {
    if (!destination.trim()) return;
    setLoading(true);
    try {
      const results = await Location.geocodeAsync(destination.trim());
      if (!results.length) throw new Error('No matching destination found');
      setLat(String(results[0].latitude));
      setLng(String(results[0].longitude));
    } catch (error: any) {
      Alert.alert('Could not find destination', error.message || 'Try a more specific city and state.');
    } finally {
      setLoading(false);
    }
  }

  function selectDestination(suggestion: DestinationSuggestion) {
    setDestination(suggestion.display_name);
    setLat(suggestion.lat);
    setLng(suggestion.lon);
    setDestinationSuggestions([]);
  }

  async function loadTrip(id: string) {
    try {
      const trip = await request(`/v1/trips/${id}`);
      setSelectedTrip(trip);
      setScreen('trip');
      if (fittedMapTripId.current !== id) fittedMapTripId.current = null;
      loadCoordination(id);
      loadTrips();
    } catch (e: any) {
      Alert.alert('Could not open trip', e.message);
    }
  }

  async function addVehicle() {
    if (!selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/vehicles`, 'POST', {
        name: `Car ${selectedTrip.vehicles.length + 1}`,
        sharing_user_id: userId
      });
      await loadTrip(selectedTrip.trip_id);
    } catch (e: any) {
      Alert.alert('Could not add vehicle', e.message);
    }
  }

  function renameVehicle(vehicle: any) {
    Alert.prompt('Rename vehicle', 'Enter a new vehicle name', async (name) => {
      if (!name?.trim()) return;
      try {
        await request(`/v1/vehicles/${vehicle.vehicle_id}`, 'PATCH', { name: name.trim() });
        await loadTrip(selectedTrip.trip_id);
      } catch (error: any) { Alert.alert('Could not rename vehicle', error.message); }
    }, 'plain-text', vehicle.name);
  }

  function deleteVehicle(vehicle: any) {
    Alert.alert('Delete vehicle?', `Remove ${vehicle.name} from this trip?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await request(`/v1/vehicles/${vehicle.vehicle_id}`, 'DELETE');
          await loadTrip(selectedTrip.trip_id);
        } catch (error: any) { Alert.alert('Could not delete vehicle', error.message); }
      } },
    ]);
  }

  async function invitePeople() {
    try {
      const invite = await request(`/v1/trips/${selectedTrip.trip_id}/invitations`, 'POST');
      await Share.share({ message: `Join my VamoMates trip: ${invite.invitation_link}` });
    } catch (error: any) { Alert.alert('Could not create invitation', error.message); }
  }

  async function acceptInvite() {
    try {
      const result = await request('/v1/trips/join', 'POST', { invite_code: inviteCode.trim() });
      await loadTrip(result.trip_id);
    } catch (error: any) { Alert.alert('Could not join trip', error.message); }
  }

  async function loadMessages(quiet = false) {
    if (!selectedTrip) return;
    try {
      const loadedMessages = await request(`/v1/trips/${selectedTrip.trip_id}/messages`);
      const isInitialLoad = !hasLoadedMessages.current;
      const newMessages = isInitialLoad ? [] : loadedMessages.filter((message: any) =>
        !seenMessageIds.current.has(message.message_id) && message.user_id !== userId
      );
      loadedMessages.forEach((message: any) => seenMessageIds.current.add(message.message_id));
      hasLoadedMessages.current = true;
      setMessages(loadedMessages);
      if (activeTripTab === 'chat') setUnreadMessageCount(0);
      else if (newMessages.length) setUnreadMessageCount((count) => count + newMessages.length);
    } catch (error: any) {
      if (!quiet) Alert.alert('Could not load chat', error.message);
    }
  }

  async function sendMessage() {
    if (!messageBody.trim() || !selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/messages`, 'POST', { body: messageBody.trim() });
      setMessageBody('');
      loadMessages();
    } catch (error: any) { Alert.alert('Could not send message', error.message); }
  }

  function addChatEmoji(emoji: string) {
    setMessageBody((current) => `${current}${emoji}`);
  }

  async function sendGiphyMedia(media: GiphyMedia) {
    if (!selectedTrip) return;
    setSendingChatAttachment(true);
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/messages`, 'POST', {
        body: messageBody.trim(),
        giphy_media_url: media.media_url,
      });
      setMessageBody('');
      setChatAttachmentPickerOpen(false);
      setChatMediaSearch('');
      await loadMessages();
    } catch (error: any) {
      Alert.alert('Could not send GIF or meme', error.message);
    } finally {
      setSendingChatAttachment(false);
    }
  }

  async function deleteMessage(messageId: string) {
    try { await request(`/v1/messages/${messageId}`, 'DELETE'); await loadMessages(); }
    catch (error: any) { Alert.alert('Could not delete message', error.message); }
  }

  async function loadStopProposals() {
    if (!selectedTrip) return;
    try { setStopProposals(await request(`/v1/trips/${selectedTrip.trip_id}/stop-proposals`)); }
    catch (error: any) { Alert.alert('Could not load stop ideas', error.message); }
  }

  async function createStopProposal() {
    if (!stopTitle.trim() || !selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/stop-proposals`, 'POST', { title: stopTitle.trim(), category: stopCategory });
      setStopTitle('');
      await loadStopProposals();
    } catch (error: any) { Alert.alert('Could not add stop idea', error.message); }
  }

  async function voteOnStop(proposal: StopProposal, vote: 'yes' | 'no') {
    try {
      await request(`/v1/stop-proposals/${proposal.proposal_id}/vote`, 'POST', { vote });
      await loadStopProposals();
    } catch (error: any) { Alert.alert('Could not save vote', error.message); }
  }

  async function deleteStopProposal(proposalId: string) {
    try { await request(`/v1/stop-proposals/${proposalId}`, 'DELETE'); await loadStopProposals(); }
    catch (error: any) { Alert.alert('Could not delete stop', error.message); }
  }

  async function loadPlans() {
    if (!selectedTrip) return;
    try { setPlans(await request(`/v1/trips/${selectedTrip.trip_id}/plans`)); }
    catch (error: any) { Alert.alert('Could not load plans', error.message); }
  }

  async function createPlan() {
    if (!planTitle.trim() || !selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/plans`, 'POST', { title: planTitle.trim(), details: planDetails.trim() || null });
      setPlanTitle('');
      setPlanDetails('');
      await loadPlans();
    } catch (error: any) { Alert.alert('Could not add plan', error.message); }
  }

  async function deletePlan(planId: string) {
    try { await request(`/v1/plans/${planId}`, 'DELETE'); await loadPlans(); }
    catch (error: any) { Alert.alert('Could not delete plan', error.message); }
  }

  async function loadPackingItems() {
    if (!selectedTrip) return;
    try { setPackingItems(await request(`/v1/trips/${selectedTrip.trip_id}/packing-items`)); }
    catch (error: any) { Alert.alert('Could not load packing list', error.message); }
  }

  async function createPackingItem() {
    if (!packingTitle.trim() || !selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/packing-items`, 'POST', {
        title: packingTitle.trim(),
        quantity: 1,
        assigned_user_id: packingAssigneeId || null,
      });
      setPackingTitle('');
      setPackingAssigneeId('');
      await loadPackingItems();
    } catch (error: any) { Alert.alert('Could not add packing item', error.message); }
  }

  async function togglePackingItem(item: PackingItem) {
    try {
      await request(`/v1/packing-items/${item.packing_item_id}`, 'PATCH', { is_packed: !item.is_packed });
      await loadPackingItems();
    } catch (error: any) { Alert.alert('Could not update packing item', error.message); }
  }

  async function deletePackingItem(itemId: string) {
    try { await request(`/v1/packing-items/${itemId}`, 'DELETE'); await loadPackingItems(); }
    catch (error: any) { Alert.alert('Could not delete packing item', error.message); }
  }

  async function loadTripPreferences() {
    if (!selectedTrip) return;
    try {
      const savedPreferences = await request(`/v1/trips/${selectedTrip.trip_id}/preferences`);
      setTripPreferences(savedPreferences);
      const mine = savedPreferences.find((preference: TripPreference) => preference.user_id === userId);
      if (mine) {
        setTravelGroup(mine.travel_group);
        setTravelPace(mine.pace);
        setInterests(mine.interests);
        setFoodPreferences(mine.food_preferences || '');
        setTravelBudget(mine.budget);
      }
    } catch (error: any) { Alert.alert('Could not load preferences', error.message); }
  }

  function toggleInterest(interest: string) {
    setInterests((current) => current.includes(interest) ? current.filter((item) => item !== interest) : [...current, interest]);
  }

  async function saveTripPreferences() {
    if (!selectedTrip) return;
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/preferences`, 'PUT', {
        travel_group: travelGroup,
        pace: travelPace,
        interests,
        food_preferences: foodPreferences.trim() || null,
        budget: travelBudget,
      });
      await loadTripPreferences();
      Alert.alert('Preferences saved', 'Your answers will help shape group suggestions.');
    } catch (error: any) { Alert.alert('Could not save preferences', error.message); }
  }

  async function loadSuggestions(proposalId?: string, category?: 'activity' | 'food', query?: string, filters?: string[]) {
    if (!selectedTrip) return;
    try {
      const parameters = proposalId ? [`proposal_id=${proposalId}`] : [];
      if (category) parameters.push(`category=${category}`);
      if (query?.trim()) parameters.push(`query=${encodeURIComponent(query.trim())}`);
      if (filters?.length) parameters.push(`filters=${encodeURIComponent(filters.join(','))}`);
      const suffix = parameters.length ? `?${parameters.join('&')}` : '';
      setSuggestions(await request(`/v1/trips/${selectedTrip.trip_id}/suggestions${suffix}`));
    } catch (error: any) { Alert.alert('Could not load suggestions', error.message); }
  }

  async function loadLiveDistances() {
    if (!selectedTrip) return;
    try {
      const result = await request(`/v1/trips/${selectedTrip.trip_id}/live-distances`);
      setLiveDistances(result.pairs || []);
      setLiveDistanceMessage(result.message || '');
    } catch (error: any) {
      setLiveDistances([]);
      setLiveDistanceMessage(error.message || 'Driving distance is temporarily unavailable.');
    }
  }

  async function loadCoordination(tripId = selectedTrip?.trip_id) {
    if (!tripId) return;
    try { setCoordination(await request(`/v1/trips/${tripId}/coordination`)); }
    catch (error: any) { Alert.alert('Could not load trip updates', error.message); }
  }

  async function postCheckIn(kind: string) {
    if (!selectedTrip) return;
    try { await request(`/v1/trips/${selectedTrip.trip_id}/check-ins`, 'POST', { kind }); await loadCoordination(); }
    catch (error: any) { Alert.alert('Could not post check-in', error.message); }
  }

  async function setMeetup() {
    if (!selectedTrip || !meetupName.trim()) return;
    if (!currentLocation) {
      Alert.alert('Enable location first', 'Use the location button above, then set the meet-up point.');
      return;
    }
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/meetup`, 'PUT', { name: meetupName.trim(), latitude: currentLocation.latitude, longitude: currentLocation.longitude });
      setMeetupName('');
      await loadCoordination();
    } catch (error: any) { Alert.alert('Could not set meet-up point', error.message); }
  }

  async function updateMeetupStatus(status: string) {
    if (!coordination?.meetup) return;
    try { await request(`/v1/meetups/${coordination.meetup.meetup_id}/status`, 'PUT', { status }); await loadCoordination(); }
    catch (error: any) { Alert.alert('Could not update meet-up status', error.message); }
  }

  function toggleSmartFilter(filter: string) {
    setSmartFilters((current) => current.includes(filter) ? current.filter((item) => item !== filter) : [...current, filter]);
  }

  async function loadPolls() {
    if (!selectedTrip) return;
    try { setPolls(await request(`/v1/trips/${selectedTrip.trip_id}/polls`)); }
    catch (error: any) { Alert.alert('Could not load polls', error.message); }
  }

  async function createPoll() {
    if (!selectedTrip || !pollQuestion.trim()) return;
    const manualOptions = pollOptions.split(',').map((option) => option.trim()).filter(Boolean);
    const options = [...selectedPollPlaces.map((place) => place.name), ...manualOptions]
      .filter((option, index, allOptions) => allOptions.findIndex((candidate) => candidate.toLocaleLowerCase() === option.toLocaleLowerCase()) === index);
    if (options.length < 2) {
      Alert.alert('Add choices', 'Choose at least two suggestions, or add custom choices separated by commas.');
      return;
    }
    try {
      await request(`/v1/trips/${selectedTrip.trip_id}/polls`, 'POST', { question: pollQuestion.trim(), category: pollCategory, options });
      setPollOptions('');
      setPollSearch('');
      setPollPlaceSuggestions([]);
      setSelectedPollPlaces([]);
      await loadPolls();
    } catch (error: any) { Alert.alert('Could not create poll', error.message); }
  }

  function togglePollPlace(place: PlaceSuggestion) {
    setSelectedPollPlaces((current) => current.some((item) => item.place_id === place.place_id)
      ? current.filter((item) => item.place_id !== place.place_id)
      : [...current, place]);
  }

  async function respondToPoll(poll: TripPoll, optionId: string) {
    try {
      await request(`/v1/polls/${poll.poll_id}/response`, 'PUT', { option_id: optionId });
      await loadPolls();
    } catch (error: any) { Alert.alert('Could not save poll response', error.message); }
  }

  async function deletePoll(pollId: string) {
    try { await request(`/v1/polls/${pollId}`, 'DELETE'); await loadPolls(); }
    catch (error: any) { Alert.alert('Could not delete poll', error.message); }
  }

  async function loadTripPhotos() {
    if (!selectedTrip) return;
    try { setTripPhotos(await request(`/v1/trips/${selectedTrip.trip_id}/photos`)); }
    catch (error: any) { Alert.alert('Could not load album', error.message); }
  }

  async function loadTripAlbums() {
    if (!selectedTrip) return;
    try { setTripAlbums(await request(`/v1/trips/${selectedTrip.trip_id}/albums`)); }
    catch (error: any) { Alert.alert('Could not load albums', error.message); }
  }

  async function createAlbum() {
    if (!selectedTrip || !albumName.trim()) return;
    try {
      const album = await request(`/v1/trips/${selectedTrip.trip_id}/albums`, 'POST', { name: albumName.trim() });
      setAlbumName('');
      setSelectedAlbumId(album.album_id);
      await loadTripAlbums();
    } catch (error: any) { Alert.alert('Could not create album', error.message); }
  }

  async function deleteAlbum(albumId: string) {
    try {
      await request(`/v1/albums/${albumId}`, 'DELETE');
      if (selectedAlbumId === albumId) setSelectedAlbumId('');
      await Promise.all([loadTripAlbums(), loadTripPhotos()]);
    } catch (error: any) { Alert.alert('Could not delete album', error.message); }
  }

  async function deletePhoto(photoId: string) {
    try {
      await request(`/v1/photos/${photoId}`, 'DELETE');
      setTripPhotos((photos) => photos.filter((photo) => photo.photo_id !== photoId));
    } catch (error: any) { Alert.alert('Could not delete photo', error.message); }
  }

  async function reactToPhoto(photo: TripPhoto, emoji: string) {
    try {
      if (photo.my_reaction === emoji) await request(`/v1/photos/${photo.photo_id}/reaction`, 'DELETE');
      else await request(`/v1/photos/${photo.photo_id}/reaction`, 'PUT', { emoji });
      await loadTripPhotos();
    } catch (error: any) { Alert.alert('Could not save reaction', error.message); }
  }

  async function chooseAndUploadPhoto() {
    if (!selectedTrip) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') {
      Alert.alert('Photo access needed', 'Allow photo access to add a memory to this trip.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    if (!asset.base64) {
      Alert.alert('Could not read photo', 'Please choose the photo again.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const uploadedPhoto = await request(`/v1/trips/${selectedTrip.trip_id}/photos`, 'POST', {
        data_base64: asset.base64,
        content_type: asset.mimeType || 'image/jpeg',
        filename: asset.fileName || `roadsync-memory-${Date.now()}.jpg`,
        caption: photoCaption.trim() || null,
        album_id: selectedAlbumId || null,
      });
      setTripPhotos((photos) => [uploadedPhoto, ...photos]);
      setPhotoCaption('');
    } catch (error: any) {
      Alert.alert('Could not add photo', error.message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function getCurrentLocation() {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('Location permission needed', 'Allow location access to share your vehicle position during a trip.');
        return;
      }
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCurrentLocation(location.coords);
    } catch (error: any) {
      Alert.alert('Could not get location', error.message || 'Please try again.');
    }
  }

  function stopLocationSharing() {
    locationSubscription.current?.remove();
    locationSubscription.current = null;
    setIsSharingLocation(false);
  }

  function showDestination() {
    if (!selectedTrip) return;
    mapRef.current?.animateToRegion({
      latitude: selectedTrip.destination_lat,
      longitude: selectedTrip.destination_lng,
      latitudeDelta: 0.08,
      longitudeDelta: 0.08,
    });
  }

  function showAllVehicles() {
    if (!selectedTrip || !mapRef.current) return;
    const coordinates = [
      { latitude: selectedTrip.destination_lat, longitude: selectedTrip.destination_lng },
      ...(coordination?.meetup ? [{ latitude: coordination.meetup.latitude, longitude: coordination.meetup.longitude }] : []),
      ...selectedTrip.vehicles.filter((vehicle: any) => vehicle.location).map((vehicle: any) => ({
        latitude: vehicle.location.latitude,
        longitude: vehicle.location.longitude,
      })),
    ];
    if (coordinates.length === 1) {
      mapRef.current.animateToRegion({ ...coordinates[0], latitudeDelta: 0.08, longitudeDelta: 0.08 });
      return;
    }
    mapRef.current.fitToCoordinates(coordinates, {
      edgePadding: { top: 70, right: 45, bottom: 70, left: 45 },
      animated: true,
    });
  }

  function shortMapLabel(name: string) {
    const trimmed = name.trim();
    return trimmed.length > 14 ? `${trimmed.slice(0, 13)}…` : trimmed;
  }

  async function startLocationSharing() {
    const vehicle = selectedTrip?.vehicles.find((item: any) => item.sharing_user_id === userId);
    if (!vehicle) {
      Alert.alert('Add a vehicle first', 'Add a vehicle assigned to your development account before sharing its location.');
      return;
    }
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      Alert.alert('Location permission needed', 'Allow location access to enable live sharing.');
      return;
    }
    locationSubscription.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 25 },
      (location) => {
        setCurrentLocation(location.coords);
        request(`/v1/vehicles/${vehicle.vehicle_id}/location`, 'PUT', {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
          accuracy_m: location.coords.accuracy,
          captured_at: new Date(location.timestamp).toISOString(),
        }).then((savedLocation) => {
          setSelectedTrip((trip: any) => ({
            ...trip,
            vehicles: trip.vehicles.map((item: any) => item.vehicle_id === vehicle.vehicle_id
              ? { ...item, location: savedLocation }
              : item),
          }));
        }).catch((error) => {
          stopLocationSharing();
          Alert.alert('Location sharing stopped', error.message || 'Could not send your location.');
        });
      }
    );
    setIsSharingLocation(true);
  }

  useEffect(() => {
    if (userId) loadTrips();
  }, [userId]);

  useEffect(() => {
    if (userId) registerPushToken();
  }, [userId]);

  useEffect(() => {
    const vehicle = selectedTrip?.vehicles?.find((item: any) => item.sharing_user_id === userId);
    if (screen !== 'trip' || !selectedTrip || !vehicle || isSharingLocation) return;
    const locationKey = `${selectedTrip.trip_id}:${vehicle.vehicle_id}`;
    if (autoStartedLocationKey.current === locationKey) return;
    autoStartedLocationKey.current = locationKey;
    startLocationSharing();
  }, [screen, selectedTrip?.trip_id, selectedTrip?.vehicles?.length, userId, isSharingLocation]);

  useEffect(() => onAuthStateChanged(auth, (firebaseUser: any) => {
    const restoreSession = async () => {
      if (firebaseUser) {
        try {
          await bootstrapFirebaseUser(firebaseUser, displayName);
        } catch {
          setUserId(null);
        }
      } else {
        setUserId(null);
      }
      setAuthReady(true);
    };
    restoreSession();
  }), []);

  useEffect(() => {
    const query = destination.trim();
    if (screen !== 'create' || query.length < 3) {
      setDestinationSuggestions([]);
      return;
    }
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`);
        if (response.ok) setDestinationSuggestions(await response.json());
      } catch {
        setDestinationSuggestions([]);
      }
    }, 500);
    return () => clearTimeout(timeout);
  }, [destination, screen]);

  useEffect(() => () => stopLocationSharing(), []);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const tripId = response.notification.request.content.data?.trip_id;
      if (typeof tripId === 'string') {
        setActiveTripTab('chat');
        loadTrip(tripId);
      }
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    seenMessageIds.current.clear();
    hasLoadedMessages.current = false;
    setUnreadMessageCount(0);
  }, [selectedTrip?.trip_id]);

  useEffect(() => {
    if (activeTripTab === 'chat') setUnreadMessageCount(0);
  }, [activeTripTab]);

  useEffect(() => {
    if (!chatAttachmentPickerOpen || chatMediaTab === 'emoji' || !selectedTrip) return;
    const timeout = setTimeout(async () => {
      setLoadingGiphyMedia(true);
      try {
        const result = await request(`/v1/trips/${selectedTrip.trip_id}/chat-media?kind=${chatMediaTab}&q=${encodeURIComponent(chatMediaSearch.trim())}`);
        setGiphyMedia(result.items || []);
      } catch (error: any) {
        setGiphyMedia([]);
        Alert.alert('Could not load media', error.message);
      } finally {
        setLoadingGiphyMedia(false);
      }
    }, chatMediaSearch.trim() ? 350 : 0);
    return () => clearTimeout(timeout);
  }, [chatAttachmentPickerOpen, chatMediaTab, chatMediaSearch, selectedTrip?.trip_id]);

  useEffect(() => {
    if (!selectedTrip || pollSearch.trim().length < 2) {
      setPollPlaceSuggestions([]);
      return;
    }
    const timeout = setTimeout(async () => {
      setSearchingPollPlaces(true);
      try {
        const result = await request(`/v1/trips/${selectedTrip.trip_id}/suggestions?category=${encodeURIComponent(pollCategory)}&query=${encodeURIComponent(pollSearch.trim())}`);
        setPollPlaceSuggestions(result.places || []);
      } catch {
        setPollPlaceSuggestions([]);
      } finally {
        setSearchingPollPlaces(false);
      }
    }, 400);
    return () => clearTimeout(timeout);
  }, [pollSearch, pollCategory, selectedTrip?.trip_id]);

  useEffect(() => {
    if (screen !== 'trip' || !selectedTrip) return;
    const refreshTimer = setInterval(() => loadTrip(selectedTrip.trip_id), 10000);
    return () => clearInterval(refreshTimer);
  }, [screen, selectedTrip?.trip_id]);

  useEffect(() => {
    if (screen !== 'trip' || !selectedTrip) return;
    loadLiveDistances();
    const refreshTimer = setInterval(loadLiveDistances, 60000);
    return () => clearInterval(refreshTimer);
  }, [screen, selectedTrip?.trip_id]);

  useEffect(() => {
    if (screen !== 'trip' || !selectedTrip) return;
    loadCoordination();
    const refreshTimer = setInterval(loadCoordination, 15000);
    return () => clearInterval(refreshTimer);
  }, [screen, selectedTrip?.trip_id]);

  useEffect(() => {
    if (screen !== 'trip' || !selectedTrip) return;
    loadMessages(true);
    const refreshTimer = setInterval(() => loadMessages(true), 10000);
    return () => clearInterval(refreshTimer);
  }, [screen, selectedTrip?.trip_id]);

  useEffect(() => {
    if (screen !== 'trip' || !selectedTrip || fittedMapTripId.current === selectedTrip.trip_id) return;
    const timer = setTimeout(() => {
      showAllVehicles();
      fittedMapTripId.current = selectedTrip.trip_id;
    }, 350);
    return () => clearTimeout(timer);
  }, [screen, selectedTrip?.trip_id]);

  if (!authReady) {
    return (
      <SafeAreaView style={styles.container}>
        <TravelBackdrop key="restoring-session" scene="random" />
        <View style={styles.hero}>
          <Text style={styles.logo}>VamoMates</Text>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.subtitle}>Restoring your secure session…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!userId) {
    return (
      <SafeAreaView style={styles.container}>
        <TravelBackdrop key="auth" scene="random" />
        <View style={styles.hero}>
          <Text style={styles.logo}>VamoMates</Text>
          <Text style={styles.subtitle}>Travel together. Stay connected.</Text>
        </View>
        <View style={styles.panel}>
          <Text style={styles.heading}>Welcome</Text>
          <TextInput style={styles.input} value={displayName}
            onChangeText={setDisplayName} placeholder="Your name" />
          <TextInput autoCapitalize="none" autoComplete="email" keyboardType="email-address" style={styles.input} value={email} onChangeText={setEmail} placeholder="Email" />
          <TextInput autoCapitalize="none" autoComplete="password" secureTextEntry style={styles.input} value={password} onChangeText={setPassword} placeholder="Password (6+ characters)" />
          <PrimaryButton title="Sign in" onPress={() => bootstrap(false)} />
          <Pressable onPress={resetPassword}><Text style={styles.resetPassword}>Forgot password?</Text></Pressable>
          <PrimaryButton title="Create account" onPress={() => bootstrap(true)} />
          {loading && <ActivityIndicator />}
          <Text style={styles.note}>Sign in securely with Firebase.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screen === 'create') {
    return (
      <SafeAreaView style={styles.container}>
        <TravelBackdrop key="create" scene="random" />
        <Header title="Create a trip" onBack={() => setScreen('home')} />
        <ScrollView contentContainerStyle={styles.panel}>
          <Text style={styles.label}>Trip name</Text>
          <TextInput style={styles.input} value={tripName} onChangeText={setTripName} />
          <Text style={styles.label}>Destination</Text>
          <TextInput style={styles.input} value={destination} onChangeText={setDestination} />
          {destinationSuggestions.map((suggestion) => (
            <Pressable key={`${suggestion.lat}-${suggestion.lon}`} style={styles.suggestion} onPress={() => selectDestination(suggestion)}>
              <Text style={styles.suggestionText}>{suggestion.display_name}</Text>
            </Pressable>
          ))}
          <PrimaryButton title="Look up destination" onPress={lookUpDestination} />
          <Text style={styles.label}>Destination latitude</Text>
          <TextInput style={styles.input} value={lat} onChangeText={setLat} keyboardType="decimal-pad" />
          <Text style={styles.label}>Destination longitude</Text>
          <TextInput style={styles.input} value={lng} onChangeText={setLng} keyboardType="decimal-pad" />
          <Text style={styles.note}>Route mode: Flexible — each car may take a different route.</Text>
          <PrimaryButton title="Create trip" onPress={createTrip} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (screen === 'invite') {
    return <SafeAreaView style={styles.container}><TravelBackdrop key="invite" scene="random" /><Header title="Join a trip" onBack={() => setScreen('home')} /><View style={styles.panel}><Text style={styles.label}>Invitation code</Text><TextInput autoCapitalize="none" style={styles.input} value={inviteCode} onChangeText={setInviteCode} placeholder="Paste invitation code" /><PrimaryButton title="Join trip" onPress={acceptInvite} /></View></SafeAreaView>;
  }

  if (screen === 'trip' && selectedTrip) {
    return (
      <SafeAreaView style={styles.container}>
        <TravelBackdrop key={`trip-${selectedTrip.trip_id}`} scene="random" />
        <Header title={selectedTrip.name} onBack={() => setScreen('home')} />
        <KeyboardAvoidingView style={styles.tripContent} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
        {activeTripTab === 'overview' && <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}>
          <PrimaryButton title="Invite people" onPress={invitePeople} />
          <Text style={styles.eyebrow}>DESTINATION</Text>
          <Text style={styles.heading}>{selectedTrip.destination_name}</Text>
          <MapView
            ref={mapRef}
            style={styles.map}
            initialRegion={{
              latitude: selectedTrip.destination_lat,
              longitude: selectedTrip.destination_lng,
              latitudeDelta: 0.08,
              longitudeDelta: 0.08,
            }}
            showsUserLocation={Boolean(currentLocation)}
          >
            <Marker
              coordinate={{ latitude: selectedTrip.destination_lat, longitude: selectedTrip.destination_lng }}
              title={selectedTrip.destination_name}
              pinColor="#DD6B20"
            >
              <View style={styles.mapMarkerLabel}>
                <View style={[styles.mapMarkerDot, styles.destinationDot]} />
                <Text style={styles.mapMarkerText}>{shortMapLabel(selectedTrip.destination_name)}</Text>
              </View>
            </Marker>
            {coordination?.meetup && <Marker coordinate={{ latitude: coordination.meetup.latitude, longitude: coordination.meetup.longitude }} title={coordination.meetup.name} description="Group meet-up point">
              <View style={styles.mapMarkerLabel}>
                <View style={[styles.mapMarkerDot, styles.meetupDot]} />
                <Text style={styles.mapMarkerText}>{shortMapLabel(coordination.meetup.name)}</Text>
              </View>
            </Marker>}
            {selectedTrip.vehicles.filter((vehicle: any) => vehicle.location).map((vehicle: any) => (
              <Marker
                key={vehicle.vehicle_id}
                coordinate={{ latitude: vehicle.location.latitude, longitude: vehicle.location.longitude }}
                title={vehicle.name}
                description="Latest shared location"
              >
                <View style={styles.mapMarkerLabel}>
                  <View style={[styles.mapMarkerDot, styles.vehicleDot]} />
                  <Text style={styles.mapMarkerText}>{shortMapLabel(vehicle.name)}</Text>
                </View>
              </Marker>
            ))}
          </MapView>
          <View style={styles.mapActions}>
            <PrimaryButton title="Show all cars" onPress={showAllVehicles} />
            <PrimaryButton title="Show destination" onPress={showDestination} />
          </View>
          <Text style={styles.sectionTitle}>Group drive distance</Text>
          <Text style={styles.note}>Road miles and driving time refresh about once a minute while vehicles share location.</Text>
          {liveDistances.map((distance) => <View key={`${distance.from_vehicle_id}-${distance.to_vehicle_id}`} style={styles.distanceCard}>
            <Text style={styles.vehicleName}>{distance.from_vehicle_name} ↔ {distance.to_vehicle_name}</Text>
            <Text style={styles.distanceValue}>{distance.distance_miles} mi · {distance.duration_minutes} min by road</Text>
          </View>)}
          {!liveDistances.length && <Text style={styles.note}>{liveDistanceMessage || 'Waiting for at least two shared vehicle locations.'}</Text>}
          <Text style={styles.sectionTitle}>Quick check-in</Text>
          <Text style={styles.note}>Let friends know what is happening without opening chat.</Text>
          <View style={styles.voteRow}>
            <VoteButton label="Arrived" active={false} onPress={() => postCheckIn('arrived')} />
            <VoteButton label="Need fuel" active={false} onPress={() => postCheckIn('fuel')} />
            <VoteButton label="Restroom" active={false} onPress={() => postCheckIn('restroom')} />
            <VoteButton label="Running late" active={false} onPress={() => postCheckIn('running_late')} />
            <VoteButton label="Need help" active={false} onPress={() => postCheckIn('need_help')} />
          </View>
          {coordination?.check_ins.slice(0, 3).map((checkIn) => <Text key={checkIn.check_in_id} style={styles.note}>• {checkIn.display_name}: {checkIn.kind.replace('_', ' ')} · {timeAgo(checkIn.created_at)}</Text>)}
          <Text style={styles.sectionTitle}>Location sharing</Text>
          <Text style={styles.note}>Location sharing starts automatically for the vehicle assigned to you. You can stop it any time.</Text>
          <PrimaryButton title={currentLocation ? 'Refresh current location' : 'Enable location access'} onPress={getCurrentLocation} />
          {currentLocation && (
            <Text style={styles.note}>
              Current location: {currentLocation.latitude.toFixed(5)}, {currentLocation.longitude.toFixed(5)}
            </Text>
          )}
          <PrimaryButton
            title={isSharingLocation ? 'Stop live sharing' : 'Start live sharing'}
            onPress={isSharingLocation ? stopLocationSharing : startLocationSharing}
          />
          <Text style={styles.note}>{isSharingLocation ? 'Sharing updates while the app is open.' : 'Live sharing is off.'}</Text>
          <Text style={styles.sectionTitle}>Meet-up point</Text>
          {coordination?.meetup ? <View style={styles.proposal}>
            <Text style={styles.vehicleName}>{coordination.meetup.name}</Text>
            <Text style={styles.note}>Tap a status so friends know your progress.</Text>
            <View style={styles.voteRow}>
              <VoteButton label="On my way" active={coordination.meetup.my_status === 'on_my_way'} onPress={() => updateMeetupStatus('on_my_way')} />
              <VoteButton label="I'm here" active={coordination.meetup.my_status === 'here'} onPress={() => updateMeetupStatus('here')} />
            </View>
            {coordination.meetup.statuses.map((status) => <Text key={status.display_name} style={styles.note}>• {status.display_name}: {status.status.replaceAll('_', ' ')}</Text>)}
          </View> : <Text style={styles.note}>No meet-up point yet.</Text>}
          {selectedTrip.members.find((member: any) => member.user_id === userId)?.role !== 'member' && <><TextInput style={styles.input} value={meetupName} onChangeText={setMeetupName} placeholder="Meet-up name, e.g. Gas station" /><PrimaryButton title="Set meet-up at my location" onPress={setMeetup} /></>}
          <Text style={styles.sectionTitle}>Vehicles ({selectedTrip.vehicles.length})</Text>
          {selectedTrip.vehicles.map((vehicle: any) => (
            <View style={styles.vehicle} key={vehicle.vehicle_id}>
                <Text style={styles.vehicleIcon}>🚙</Text>
              <View style={{flex: 1}}>
                <Text style={styles.vehicleName}>{vehicle.name}</Text>
                {(vehicle.sharing_user_id === userId || selectedTrip.members.find((member: any) => member.user_id === userId)?.role !== 'member') && (
                  <View style={styles.vehicleActions}>
                    <Pressable onPress={() => renameVehicle(vehicle)}><Text style={styles.rename}>Rename</Text></Pressable>
                    <Pressable onPress={() => deleteVehicle(vehicle)}><Text style={styles.delete}>Delete</Text></Pressable>
                  </View>
                )}
                <Text style={styles.note}>
                  Status: {isSharingLocation && vehicle.sharing_user_id === userId ? 'sharing live location' : vehicle.status}
                </Text>
                {vehicle.location && (
                  <Text style={styles.note}>
                    Updated {timeAgo(vehicle.location.captured_at)} · {vehicle.location.latitude.toFixed(5)}, {vehicle.location.longitude.toFixed(5)}
                  </Text>
                )}
              </View>
            </View>
          ))}
          <PrimaryButton title="Add vehicle" onPress={addVehicle} />
          <Text style={styles.sectionTitle}>Trip members ({selectedTrip.members.length})</Text>
          {selectedTrip.members.map((member: any) => (
            <Text key={member.user_id} style={styles.member}>• {member.display_name} — {member.role}</Text>
          ))}
        </ScrollView>}
        {activeTripTab === 'chat' && <View style={styles.tripScroll}>
          <ScrollView style={styles.chatMessages} contentContainerStyle={styles.panel} keyboardShouldPersistTaps="handled">
            <Text style={styles.heading}>Trip chat</Text>
            <Text style={styles.note}>Discuss stops, timing, and anything the group needs.</Text>
            {messages.length === 0 && <Text style={styles.note}>No messages yet. Start the conversation.</Text>}
            {messages.map((message) => <View key={message.message_id} style={styles.message}><Text style={styles.vehicleName}>{message.display_name}</Text>{message.body ? <Text>{message.body}</Text> : null}{message.attachment_url ? <Image source={{ uri: message.attachment_url }} style={styles.chatAttachment} resizeMode="contain" /> : null}{message.can_delete && <DeleteButton label="Delete" onPress={() => deleteMessage(message.message_id)} />}</View>)}
          </ScrollView>
          <View style={styles.chatComposerBar}>
            {chatAttachmentPickerOpen && <View style={styles.chatAttachmentTray}>
              <View style={styles.chatMediaTabs}>
                <CategoryButton label="Emoji" active={chatMediaTab === 'emoji'} onPress={() => setChatMediaTab('emoji')} />
                <CategoryButton label="GIFs" active={chatMediaTab === 'gif'} onPress={() => setChatMediaTab('gif')} />
                <CategoryButton label="Memes" active={chatMediaTab === 'meme'} onPress={() => setChatMediaTab('meme')} />
              </View>
              {chatMediaTab === 'emoji' && <View style={styles.emojiGrid}>{CHAT_EMOJIS.map((emoji) => <Pressable key={emoji} style={styles.emojiButton} onPress={() => addChatEmoji(emoji)}><Text style={styles.emojiText}>{emoji}</Text></Pressable>)}</View>}
              {chatMediaTab !== 'emoji' && <>
                <TextInput style={styles.input} value={chatMediaSearch} onChangeText={setChatMediaSearch} placeholder={chatMediaTab === 'gif' ? 'Search GIFs' : 'Search memes'} />
                {loadingGiphyMedia && <ActivityIndicator />}
                {!loadingGiphyMedia && giphyMedia.length === 0 && <Text style={styles.note}>No results right now. Try a different search.</Text>}
                <View style={styles.giphyGrid}>{giphyMedia.map((media) => <Pressable key={media.id} style={styles.giphyTile} onPress={() => sendGiphyMedia(media)} disabled={sendingChatAttachment}><Image source={{ uri: media.preview_url }} style={styles.giphyImage} resizeMode="cover" /></Pressable>)}</View>
                <Text style={styles.giphyCredit}>Powered by GIPHY</Text>
              </>}
            </View>}
            <View style={styles.chatComposer}>
              <TextInput style={[styles.input, styles.chatInput]} value={messageBody} onChangeText={setMessageBody} placeholder="Message the group" multiline />
              <Pressable style={styles.attachmentButton} onPress={() => { setChatAttachmentPickerOpen((open) => !open); setChatMediaTab('emoji'); setChatMediaSearch(''); }} disabled={sendingChatAttachment}><Text style={styles.attachmentButtonText}>{sendingChatAttachment ? 'Uploading…' : '+'}</Text></Pressable>
              <Pressable style={styles.sendButton} onPress={sendMessage}><Text style={styles.sendButtonText}>Send</Text></Pressable>
            </View>
          </View>
        </View>}
        {activeTripTab === 'stops' && <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}>
          <Text style={styles.heading}>Stops & food</Text>
          <Text style={styles.note}>Add an idea for the group, then vote. Everyone in the trip sees the same list.</Text>
          <TextInput style={styles.input} value={stopTitle} onChangeText={setStopTitle} placeholder="Example: Tacos near Asheville" />
          <View style={styles.categoryRow}>
            <CategoryButton label="Food" active={stopCategory === 'food'} onPress={() => setStopCategory('food')} />
            <CategoryButton label="Break" active={stopCategory === 'break'} onPress={() => setStopCategory('break')} />
            <CategoryButton label="Sight" active={stopCategory === 'sight'} onPress={() => setStopCategory('sight')} />
          </View>
          <PrimaryButton title="Suggest this stop" onPress={createStopProposal} />
          <Text style={styles.sectionTitle}>Group ideas</Text>
          {stopProposals.length === 0 && <Text style={styles.note}>No suggestions yet. Add the first one above.</Text>}
          {stopProposals.map((proposal) => <View key={proposal.proposal_id} style={styles.proposal}>
            <Text style={styles.vehicleName}>{proposal.title}</Text>
            <Text style={styles.note}>{proposal.category} · suggested by {proposal.display_name}</Text>
            <View style={styles.voteRow}>
              <VoteButton label={`Yes ${proposal.yes_count}`} active={proposal.my_vote === 'yes'} onPress={() => voteOnStop(proposal, 'yes')} />
              <VoteButton label={`No ${proposal.no_count}`} active={proposal.my_vote === 'no'} onPress={() => voteOnStop(proposal, 'no')} />
            </View>
            {proposal.can_delete && <DeleteButton label="Delete stop" onPress={() => deleteStopProposal(proposal.proposal_id)} />}
          </View>)}
          <Text style={styles.sectionTitle}>Group polls</Text>
          <Text style={styles.note}>Search nearby places, select as many choices as you want, then let the group vote. You can search again and keep choices from different results.</Text>
          <TextInput style={styles.input} value={pollQuestion} onChangeText={setPollQuestion} placeholder="Example: Where should we stop for lunch?" />
          <View style={styles.categoryRow}>
            <CategoryButton label="Food" active={pollCategory === 'food'} onPress={() => setPollCategory('food')} />
            <CategoryButton label="Cuisine" active={pollCategory === 'cuisine'} onPress={() => setPollCategory('cuisine')} />
            <CategoryButton label="Places" active={pollCategory === 'places'} onPress={() => setPollCategory('places')} />
          </View>
          <TextInput style={styles.input} value={pollSearch} onChangeText={setPollSearch} placeholder="Type a cuisine, restaurant, museum, or place" />
          {searchingPollPlaces && <ActivityIndicator />}
          {pollSearch.trim().length >= 2 && !searchingPollPlaces && pollPlaceSuggestions.length === 0 && <Text style={styles.note}>No nearby matches yet. Try another search.</Text>}
          {pollPlaceSuggestions.length > 0 && <View style={styles.pollSuggestionList}>{pollPlaceSuggestions.map((place) => {
            const selected = selectedPollPlaces.some((item) => item.place_id === place.place_id);
            return <Pressable key={place.place_id} style={[styles.pollSuggestion, selected && styles.pollSuggestionSelected]} onPress={() => togglePollPlace(place)}><View style={{ flex: 1 }}><Text style={styles.vehicleName}>{place.name}{place.rating ? ` · ★ ${place.rating}` : ''}</Text><Text style={styles.note}>{place.address || place.type?.replaceAll('_', ' ')}</Text></View><Text style={styles.pollSelectText}>{selected ? 'Selected ✓' : 'Add'}</Text></Pressable>;
          })}</View>}
          {selectedPollPlaces.length > 0 && <><Text style={styles.label}>Poll choices ({selectedPollPlaces.length})</Text><View style={styles.voteRow}>{selectedPollPlaces.map((place) => <Pressable key={place.place_id} style={styles.selectedPollChoice} onPress={() => togglePollPlace(place)}><Text style={styles.selectedPollChoiceText}>{place.name} ×</Text></Pressable>)}</View></>}
          <TextInput style={styles.input} value={pollOptions} onChangeText={setPollOptions} placeholder="Optional custom choices, separated by commas" />
          <PrimaryButton title="Create poll" onPress={createPoll} />
          {polls.length === 0 && <Text style={styles.note}>No polls yet. Create one for the group.</Text>}
          {polls.map((poll) => <View key={poll.poll_id} style={styles.proposal}>
            <Text style={styles.vehicleName}>{poll.question}</Text>
            <Text style={styles.note}>{poll.category} · started by {poll.display_name}</Text>
            <View style={styles.voteRow}>{poll.options.map((option) => <VoteButton key={option.option_id} label={`${option.label} (${option.vote_count})`} active={poll.my_option_id === option.option_id} onPress={() => respondToPoll(poll, option.option_id)} />)}</View>
            {poll.can_delete && <DeleteButton label="Delete poll" onPress={() => deletePoll(poll.poll_id)} />}
          </View>)}
        </ScrollView>}
        {activeTripTab === 'suggestions' && <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}>
          <Text style={styles.heading}>Suggestions</Text>
          <Text style={styles.note}>Tell the group what you enjoy. VamoMates combines everyone’s answers before recommending nearby places.</Text>
          <Text style={styles.label}>Who are you travelling with?</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
            <AssigneeButton label="Solo" active={travelGroup === 'solo'} onPress={() => setTravelGroup('solo')} />
            <AssigneeButton label="Couple" active={travelGroup === 'couple'} onPress={() => setTravelGroup('couple')} />
            <AssigneeButton label="Family" active={travelGroup === 'family'} onPress={() => setTravelGroup('family')} />
            <AssigneeButton label="Friends" active={travelGroup === 'friends'} onPress={() => setTravelGroup('friends')} />
          </ScrollView>
          <Text style={styles.label}>Travel pace</Text>
          <View style={styles.categoryRow}>
            <CategoryButton label="Relaxed" active={travelPace === 'relaxed'} onPress={() => setTravelPace('relaxed')} />
            <CategoryButton label="Balanced" active={travelPace === 'balanced'} onPress={() => setTravelPace('balanced')} />
            <CategoryButton label="Active" active={travelPace === 'active'} onPress={() => setTravelPace('active')} />
          </View>
          <Text style={styles.label}>Things you like to do (select all that apply)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
            {[['Food', 'food'], ['Nature', 'nature'], ['Museums & history', 'history'], ['Shopping', 'shopping'], ['Adventure', 'adventure'], ['Nightlife', 'nightlife']].map(([label, value]) => <AssigneeButton key={value} label={label} active={interests.includes(value)} onPress={() => toggleInterest(value)} />)}
          </ScrollView>
          <Text style={styles.label}>Food and cuisine preferences</Text>
          <TextInput style={styles.input} value={foodPreferences} onChangeText={setFoodPreferences} placeholder="For food only: e.g. Indian, vegetarian, tacos" />
          <Text style={styles.label}>Budget</Text>
          <View style={styles.categoryRow}>
            <CategoryButton label="Low" active={travelBudget === 'low'} onPress={() => setTravelBudget('low')} />
            <CategoryButton label="Moderate" active={travelBudget === 'moderate'} onPress={() => setTravelBudget('moderate')} />
            <CategoryButton label="Flexible" active={travelBudget === 'flexible'} onPress={() => setTravelBudget('flexible')} />
          </View>
          <PrimaryButton title="Save my preferences" onPress={saveTripPreferences} />
          <Text style={styles.sectionTitle}>Group profile</Text>
          {tripPreferences.length === 0 && <Text style={styles.note}>No one has completed preferences yet.</Text>}
          {tripPreferences.map((preference) => <Text key={preference.user_id} style={styles.member}>• {preference.display_name}: {preference.interests.length ? preference.interests.join(', ') : 'Open to ideas'}</Text>)}
          <Text style={styles.sectionTitle}>What do you feel like right now?</Text>
          <Text style={styles.note}>Type anything naturally, such as “Indian food”, “museums”, or “a kid-friendly nature stop”. Then select as many filters as help.</Text>
          <TextInput style={styles.input} value={smartRequest} onChangeText={setSmartRequest} placeholder="Example: Indian food or museums" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
            {['Food', 'Activities', 'Kids', 'Nature', 'Shopping', 'Quick stop', 'Open now', 'Low detour'].map((filter) => <AssigneeButton key={filter} label={filter} active={smartFilters.includes(filter.toLowerCase())} onPress={() => toggleSmartFilter(filter.toLowerCase())} />)}
          </ScrollView>
          <PrimaryButton title="Find suitable places" onPress={() => loadSuggestions(undefined, undefined, smartRequest, smartFilters)} />
          <Text style={styles.sectionTitle}>Voted stop ideas</Text>
          <Text style={styles.note}>Stop ideas unlock recommendations after all members vote, or when Yes reaches 60% of the trip.</Text>
          {stopProposals.map((proposal) => <Pressable key={proposal.proposal_id} style={styles.proposal} onPress={() => loadSuggestions(proposal.proposal_id)}><Text style={styles.vehicleName}>{proposal.title}</Text><Text style={styles.note}>Check group consensus and nearby recommendations</Text></Pressable>)}
          {suggestions && !suggestions.ready && <Text style={styles.note}>{suggestions.reason}: {suggestions.yes_votes}/{suggestions.required_yes} Yes votes, {suggestions.votes_received}/{suggestions.member_count} members voted.</Text>}
          {suggestions?.ready && <Text style={styles.note}>{suggestions.preferences_received}/{suggestions.member_count} members shared preferences.</Text>}
          {suggestions?.places.map((place) => <Pressable key={place.place_id} style={styles.proposal} onPress={() => place.maps_url && Linking.openURL(place.maps_url)}><Text style={styles.vehicleName}>{place.name}{place.rating ? ` · ★ ${place.rating}` : ''}</Text><Text style={styles.note}>{place.type?.replaceAll('_', ' ')}{place.address ? ` · ${place.address}` : ''}</Text>{place.drive_miles !== undefined && <Text style={styles.routeEstimate}>~{place.drive_miles} mi · {place.drive_minutes} min from the group{place.detour_minutes ? ` · adds ~${place.detour_miles} mi / ${place.detour_minutes} min` : ' · on the way'}</Text>}</Pressable>)}
        </ScrollView>}
        {activeTripTab === 'plans' && <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}>
          <Text style={styles.heading}>Plans</Text>
          <View style={styles.categoryRow}>
            <CategoryButton label="Itinerary" active={plansTab === 'itinerary'} onPress={() => { setPlansTab('itinerary'); loadPlans(); }} />
            <CategoryButton label="Packing" active={plansTab === 'packing'} onPress={() => { setPlansTab('packing'); loadPackingItems(); }} />
          </View>
          {plansTab === 'itinerary' && <>
            <Text style={styles.note}>Add activities, meet-up times, or anything the group plans to do.</Text>
            <TextInput style={styles.input} value={planTitle} onChangeText={setPlanTitle} placeholder="Example: Meet at the hotel at 6 PM" />
            <TextInput style={styles.input} value={planDetails} onChangeText={setPlanDetails} placeholder="Optional details" multiline />
            <PrimaryButton title="Add to itinerary" onPress={createPlan} />
            {plans.length === 0 && <Text style={styles.note}>No plans yet. Add the first activity above.</Text>}
            {plans.map((plan) => <View key={plan.plan_id} style={styles.proposal}><Text style={styles.vehicleName}>{plan.title}</Text>{plan.details && <Text>{plan.details}</Text>}<Text style={styles.note}>Added by {plan.display_name}</Text>{plan.can_delete && <DeleteButton label="Delete plan" onPress={() => deletePlan(plan.plan_id)} />}</View>)}
          </>}
          {plansTab === 'packing' && <>
            <Text style={styles.note}>Use one shared checklist so nothing is forgotten. Add several items at once by separating names with commas.</Text>
            <TextInput style={styles.input} value={packingTitle} onChangeText={setPackingTitle} placeholder="Example: Phone charger, sunscreen, beach towel" />
            <Text style={styles.label}>Who is bringing it?</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
              <AssigneeButton label="Anyone" active={!packingAssigneeId} onPress={() => setPackingAssigneeId('')} />
              {selectedTrip.members.map((member: any) => <AssigneeButton key={member.user_id} label={member.display_name} active={packingAssigneeId === member.user_id} onPress={() => setPackingAssigneeId(member.user_id)} />)}
            </ScrollView>
            <PrimaryButton title="Add packing item" onPress={createPackingItem} />
            <Text style={styles.label}>Show packing for</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
              <AssigneeButton label="Everyone" active={packingPersonFilter === 'all'} onPress={() => setPackingPersonFilter('all')} />
              <AssigneeButton label="Anyone" active={packingPersonFilter === 'unassigned'} onPress={() => setPackingPersonFilter('unassigned')} />
              {selectedTrip.members.map((member: any) => <AssigneeButton key={member.user_id} label={member.display_name} active={packingPersonFilter === member.user_id} onPress={() => setPackingPersonFilter(member.user_id)} />)}
            </ScrollView>
            <View style={styles.categoryRow}>
              <CategoryButton label="All" active={packingStatusFilter === 'all'} onPress={() => setPackingStatusFilter('all')} />
              <CategoryButton label="Pending" active={packingStatusFilter === 'pending'} onPress={() => setPackingStatusFilter('pending')} />
              <CategoryButton label="Done" active={packingStatusFilter === 'done'} onPress={() => setPackingStatusFilter('done')} />
            </View>
            {packingItems.length === 0 && <Text style={styles.note}>No items yet. Add what the group needs.</Text>}
            {packingItems.length > 0 && packingGroups.length === 0 && <Text style={styles.note}>No packing items match these filters.</Text>}
            {packingGroups.map((group) => <View key={group.id} style={styles.packingGroup}><Text style={styles.sectionTitle}>{group.name}</Text>{group.items.map((item: PackingItem) => <View key={item.packing_item_id} style={styles.packingItem}><Pressable onPress={() => togglePackingItem(item)}><Text style={styles.checkmark}>{item.is_packed ? '✓' : '○'}</Text></Pressable><View style={{ flex: 1 }}><Text style={[styles.vehicleName, item.is_packed && styles.packedText]}>{item.title}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</Text><Text style={styles.note}>{item.is_packed ? 'Done' : 'Pending'}</Text></View><Pressable onPress={() => togglePackingItem(item)}><Text style={styles.statusAction}>{item.is_packed ? 'Mark pending' : 'Mark done'}</Text></Pressable>{item.can_delete && <DeleteButton label="Delete" onPress={() => deletePackingItem(item.packing_item_id)} />}</View>)}</View>)}
          </>}
        </ScrollView>}
        {activeTripTab === 'memories' && <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}>
          <Text style={styles.heading}>Memories</Text>
          <Text style={styles.note}>Create albums and add photos for the whole trip. Only trip members can open them.</Text>
          <TextInput style={styles.input} value={albumName} onChangeText={setAlbumName} placeholder="New album name, e.g. Beach day" maxLength={100} />
          <PrimaryButton title="Create album" onPress={createAlbum} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeRow}>
            <AssigneeButton label="All photos" active={!selectedAlbumId} onPress={() => setSelectedAlbumId('')} />
            {tripAlbums.map((album) => <Pressable key={album.album_id} style={[styles.albumCard, selectedAlbumId === album.album_id && styles.albumCardActive]} onPress={() => setSelectedAlbumId(album.album_id)}>
              {album.cover_url ? <Image source={{ uri: album.cover_url }} style={styles.albumCover} resizeMode="cover" /> : <View style={styles.albumCoverPlaceholder}><Text>📷</Text></View>}
              <Text style={styles.albumName}>{album.name}</Text><Text style={styles.note}>{album.photo_count} {album.photo_count === 1 ? 'photo' : 'photos'}</Text>
              {album.can_delete && <DeleteButton label="Delete album" onPress={() => deleteAlbum(album.album_id)} />}
            </Pressable>)}
          </ScrollView>
          <View style={styles.categoryRow}>
            <CategoryButton label="All uploads" active={photoScope === 'all'} onPress={() => setPhotoScope('all')} />
            <CategoryButton label="My uploads" active={photoScope === 'mine'} onPress={() => setPhotoScope('mine')} />
          </View>
          <TextInput style={styles.input} value={photoCaption} onChangeText={setPhotoCaption} placeholder="Optional caption" maxLength={300} />
          <PrimaryButton title={uploadingPhoto ? 'Uploading photo…' : 'Choose and upload photo'} onPress={chooseAndUploadPhoto} />
          {uploadingPhoto && <ActivityIndicator />}
          {tripPhotos.filter((photo) => (!selectedAlbumId || photo.album_id === selectedAlbumId) && (photoScope === 'all' || photo.can_delete)).length === 0 && <Text style={styles.note}>No photos here yet. Add the first trip memory.</Text>}
          {tripPhotos.filter((photo) => (!selectedAlbumId || photo.album_id === selectedAlbumId) && (photoScope === 'all' || photo.can_delete)).map((photo) => <View key={photo.photo_id} style={styles.photoCard}>
            {photo.url ? <Image source={{ uri: photo.url }} style={styles.tripPhoto} resizeMode="cover" /> : <Text style={styles.note}>Photo preview is temporarily unavailable.</Text>}
            <Text style={styles.vehicleName}>{photo.caption || 'Trip memory'}</Text>
            <Text style={styles.note}>Added by {photo.display_name}</Text>
            <View style={styles.reactionRow}>
              <ReactionButton emoji="❤️" count={photo.reactions.find((reaction) => reaction.emoji === 'love')?.count || 0} active={photo.my_reaction === 'love'} onPress={() => reactToPhoto(photo, 'love')} />
              <ReactionButton emoji="😂" count={photo.reactions.find((reaction) => reaction.emoji === 'laugh')?.count || 0} active={photo.my_reaction === 'laugh'} onPress={() => reactToPhoto(photo, 'laugh')} />
              <ReactionButton emoji="👍" count={photo.reactions.find((reaction) => reaction.emoji === 'like')?.count || 0} active={photo.my_reaction === 'like'} onPress={() => reactToPhoto(photo, 'like')} />
            </View>
            {photo.can_delete && <DeleteButton label="Delete photo" onPress={() => deletePhoto(photo.photo_id)} />}
          </View>)}
        </ScrollView>}
        <View style={styles.bottomNavigation}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabBar}>
            <TripTab label="Overview" active={activeTripTab === 'overview'} onPress={() => setActiveTripTab('overview')} />
            <TripTab label="Stops" active={activeTripTab === 'stops'} onPress={() => { setActiveTripTab('stops'); loadStopProposals(); loadPolls(); }} />
            <TripTab label="Ideas" active={activeTripTab === 'suggestions'} onPress={() => { setActiveTripTab('suggestions'); loadTripPreferences(); loadStopProposals(); }} />
            <TripTab label={unreadMessageCount ? `Chat (${unreadMessageCount})` : 'Chat'} active={activeTripTab === 'chat'} onPress={() => { setActiveTripTab('chat'); loadMessages(); }} />
            <TripTab label="Plans" active={activeTripTab === 'plans'} onPress={() => { setActiveTripTab('plans'); loadPlans(); }} />
            <TripTab label="Memories" active={activeTripTab === 'memories'} onPress={() => { setActiveTripTab('memories'); loadTripPhotos(); loadTripAlbums(); }} />
          </ScrollView>
        </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <TravelBackdrop key="home" scene="random" />
      <View style={styles.homeHeader}>
        <Text style={styles.logo}>VamoMates</Text>
        <Text style={styles.subtitle}>Your group, one journey.</Text>
      </View>
      <View style={styles.panel}>
        <Text style={styles.label}>Your name</Text>
        <TextInput style={styles.input} value={displayName} onChangeText={setDisplayName} placeholder="Your name" />
        <PrimaryButton title="Save name" onPress={updateDisplayName} />
      <PrimaryButton title="+ Create a trip" onPress={() => setScreen('create')} />
        <PrimaryButton title="Join with invitation" onPress={() => setScreen('invite')} />
        <Text style={styles.sectionTitle}>Your trips</Text>
        {loading ? <ActivityIndicator /> : (
          <FlatList
            data={trips}
            keyExtractor={(item) => item.trip_id}
            ListEmptyComponent={<Text style={styles.note}>No trips yet. Create your first road trip.</Text>}
            renderItem={({item}) => (
              <Pressable style={styles.tripCard} onPress={() => loadTrip(item.trip_id)}>
                <Text style={styles.tripName}>{item.name}</Text>
                <Text style={styles.note}>{item.destination_name} · {item.status}</Text>
              </Pressable>
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function ConfigurationError({message}: {message: string}) {
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.configurationError}>
        <Text style={styles.logo}>VamoMates</Text>
        <Text style={styles.heading}>App setup needed</Text>
        <Text style={styles.note}>{message}</Text>
        <Text style={styles.note}>Please install the latest app build after its release configuration is updated.</Text>
      </View>
    </SafeAreaView>
  );
}

function Header({title, onBack}: {title: string; onBack: () => void}) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onBack}><Text style={styles.back}>‹ Back</Text></Pressable>
      <Text style={styles.headerTitle}>{title}</Text>
    </View>
  );
}

function TravelBackdrop({scene}: {scene: 'coast' | 'metro' | 'random'}) {
  const [variant] = useState<'coast' | 'metro'>(() => scene === 'random'
    ? (Math.random() < 0.5 ? 'coast' : 'metro')
    : scene);
  const source = variant === 'coast'
    ? require('./assets/coastal-travel-background.png')
    : require('./assets/metro-travel-background.png');

  return <>
    <Image source={source} style={styles.travelBackground} resizeMode="cover" />
    <View pointerEvents="none" style={styles.backgroundWash} />
  </>;
}

function PrimaryButton({title, onPress}: {title: string; onPress: () => void}) {
  return <Pressable style={styles.button} onPress={onPress}><Text style={styles.buttonText}>{title}</Text></Pressable>;
}

function DeleteButton({label, onPress}: {label: string; onPress: () => void}) {
  return <Pressable onPress={() => Alert.alert('Delete this item?', 'Only the person who created it can delete it.', [{text: 'Cancel', style: 'cancel'}, {text: 'Delete', style: 'destructive', onPress}])}><Text style={styles.deleteAction}>{label}</Text></Pressable>;
}

function ReactionButton({emoji, count, active, onPress}: {emoji: string; count: number; active: boolean; onPress: () => void}) {
  return <Pressable style={[styles.reactionButton, active && styles.reactionButtonActive]} onPress={onPress}><Text>{emoji} {count || ''}</Text></Pressable>;
}

function TripTab({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) {
  return <Pressable style={[styles.tab, active && styles.activeTab]} onPress={onPress}><Text style={[styles.tabText, active && styles.activeTabText]}>{label}</Text></Pressable>;
}

function TripSection({title, description}: {title: string; description: string}) {
  return <ScrollView style={styles.tripScroll} contentContainerStyle={styles.panel}><Text style={styles.heading}>{title}</Text><Text style={styles.note}>{description}</Text></ScrollView>;
}

function CategoryButton({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) {
  return <Pressable style={[styles.categoryButton, active && styles.categoryButtonActive]} onPress={onPress}><Text style={[styles.categoryText, active && styles.categoryTextActive]}>{label}</Text></Pressable>;
}

function VoteButton({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) {
  return <Pressable style={[styles.voteButton, active && styles.voteButtonActive]} onPress={onPress}><Text style={[styles.voteText, active && styles.voteTextActive]}>{label}</Text></Pressable>;
}

function AssigneeButton({label, active, onPress}: {label: string; active: boolean; onPress: () => void}) {
  return <Pressable style={[styles.assigneeChip, active && styles.assigneeChipActive]} onPress={onPress}><Text style={[styles.assigneeText, active && styles.assigneeTextActive]}>{label}</Text></Pressable>;
}

function timeAgo(value: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#F8FAFC'},
  configurationError: {flex: 1, justifyContent: 'center', padding: 24, gap: 16},
  travelBackground: {...StyleSheet.absoluteFill, width: '100%', height: '100%'},
  backgroundWash: {...StyleSheet.absoluteFill, backgroundColor: 'rgba(248, 250, 252, 0.68)'},
  hero: {padding: 32, paddingTop: 70, backgroundColor: '#1D4ED8', borderBottomLeftRadius: 30, borderBottomRightRadius: 30},
  homeHeader: {padding: 28, paddingTop: 45, backgroundColor: '#1D4ED8', borderBottomLeftRadius: 30, borderBottomRightRadius: 30},
  logo: {fontSize: 34, fontWeight: '800', color: '#FFFFFF'},
  subtitle: {fontSize: 15, color: '#DBEAFE', marginTop: 6},
  panel: {backgroundColor: 'rgba(255, 255, 255, 0.91)', margin: 18, padding: 20, borderRadius: 18, gap: 13, shadowColor: '#1E3A8A', shadowOpacity: 0.08, shadowRadius: 12, elevation: 2},
  tripScroll: {flex: 1},
  tripContent: {flex: 1},
  chatMessages: {flex: 1},
  bottomNavigation: {backgroundColor: 'rgba(255, 255, 255, 0.94)', borderTopWidth: 1, borderTopColor: '#BFDBFE', paddingTop: 10, paddingBottom: 12},
  tabBar: {paddingHorizontal: 14, gap: 8},
  tab: {paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: '#DBEAFE'},
  activeTab: {backgroundColor: '#0F766E'},
  tabText: {fontWeight: '700', color: '#1E40AF'},
  activeTabText: {color: '#FFFFFF'},
  heading: {fontSize: 24, fontWeight: '700', color: '#0F172A'},
  label: {fontWeight: '600', color: '#1E3A8A'},
  input: {borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#FFFFFF', borderRadius: 10, padding: 13, color: '#0F172A'},
  chatComposer: {flexDirection: 'row', alignItems: 'flex-end', gap: 8},
  chatComposerBar: {backgroundColor: 'rgba(255, 255, 255, 0.96)', borderTopWidth: 1, borderTopColor: '#BFDBFE', padding: 12},
  chatInput: {flex: 1, maxHeight: 120},
  attachmentButton: {backgroundColor: '#E0F2FE', borderRadius: 10, minWidth: 44, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 10},
  attachmentButtonText: {color: '#075985', fontWeight: '700', fontSize: 22},
  chatAttachmentTray: {gap: 9, paddingBottom: 12},
  chatMediaTabs: {flexDirection: 'row', gap: 8},
  emojiGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 5},
  emojiButton: {width: '10%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#F8FAFC'},
  emojiText: {fontSize: 22},
  giphyGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, maxHeight: 250, overflow: 'hidden'},
  giphyTile: {width: '31.5%', height: 82, borderRadius: 8, overflow: 'hidden', backgroundColor: '#E2E8F0'},
  giphyImage: {width: '100%', height: '100%'},
  giphyCredit: {fontSize: 10, textAlign: 'right', color: '#64748B'},
  sendButton: {backgroundColor: '#2563EB', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 13},
  sendButtonText: {color: '#FFFFFF', fontWeight: '700'},
  chatAttachment: {width: '100%', height: 220, borderRadius: 10, backgroundColor: '#E2E8F0'},
  pollSuggestionList: {borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 12, overflow: 'hidden'},
  pollSuggestion: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#DBEAFE'},
  pollSuggestionSelected: {backgroundColor: '#ECFDF5'},
  pollSelectText: {color: '#0F766E', fontWeight: '700', fontSize: 12},
  selectedPollChoice: {backgroundColor: '#CCFBF1', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 7},
  selectedPollChoiceText: {color: '#115E59', fontWeight: '700', fontSize: 12},
  suggestion: {padding: 11, borderRadius: 10, backgroundColor: '#EFF6FF'},
  suggestionText: {color: '#1E40AF'},
  button: {backgroundColor: '#2563EB', borderRadius: 12, padding: 15, alignItems: 'center', marginVertical: 5, shadowColor: '#1E3A8A', shadowOpacity: 0.16, shadowRadius: 5, elevation: 2},
  buttonText: {color: '#FFFFFF', fontWeight: '700', fontSize: 16},
  resetPassword: {color: '#1D4ED8', fontWeight: '700', textAlign: 'center', paddingVertical: 4},
  note: {fontSize: 12, color: '#78716C', lineHeight: 18},
  sectionTitle: {fontSize: 18, fontWeight: '700', color: '#0F766E', marginTop: 12},
  tripCard: {padding: 15, borderRadius: 12, backgroundColor: '#EFF6FF', borderLeftWidth: 5, borderLeftColor: '#38BDF8', marginVertical: 5},
  tripName: {fontSize: 16, fontWeight: '700', color: '#1E40AF'},
  header: {padding: 18, flexDirection: 'row', alignItems: 'center', gap: 18, backgroundColor: '#1D4ED8'},
  back: {fontSize: 17, color: '#FFFFFF'},
  headerTitle: {fontSize: 20, fontWeight: '700', color: '#FFFFFF', flex: 1},
  eyebrow: {fontSize: 11, letterSpacing: 1.5, color: '#2563EB', fontWeight: '700'},
  map: {height: 360, borderRadius: 14, borderWidth: 3, borderColor: '#93C5FD'},
  mapActions: {flexDirection: 'row', gap: 8},
  mapMarkerLabel: {alignItems: 'center', gap: 2},
  mapMarkerDot: {width: 17, height: 17, borderRadius: 9, borderWidth: 2, borderColor: '#FFFFFF'},
  vehicleDot: {backgroundColor: '#16A34A'},
  destinationDot: {backgroundColor: '#F97316'},
  meetupDot: {backgroundColor: '#7C3AED'},
  mapMarkerText: {backgroundColor: '#FFFFFF', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2, color: '#0F172A', fontSize: 11, fontWeight: '700', shadowColor: '#0F172A', shadowOpacity: 0.15, shadowRadius: 3, elevation: 2},
  vehicle: {flexDirection: 'row', alignItems: 'center', padding: 13, backgroundColor: '#ECFDF5', borderRadius: 12, gap: 12},
  vehicleIcon: {fontSize: 26},
  vehicleName: {fontWeight: '700', color: '#0F3D56'},
  rename: {color: '#0F766E', fontWeight: '600', marginTop: 4},
  delete: {color: '#C53030', fontWeight: '600', marginTop: 4},
  deleteAction: {color: '#C53030', fontWeight: '700', marginTop: 4},
  vehicleActions: {flexDirection: 'row', gap: 16},
  message: {padding: 12, borderRadius: 10, backgroundColor: '#E0F2FE', gap: 4},
  photoCard: {padding: 12, borderRadius: 12, backgroundColor: '#EFF6FF', gap: 7},
  tripPhoto: {width: '100%', height: 220, borderRadius: 10, backgroundColor: '#BFDBFE'},
  categoryRow: {flexDirection: 'row', gap: 8},
  assigneeRow: {gap: 8, paddingVertical: 2},
  albumChoice: {flexDirection: 'row', alignItems: 'center', gap: 4},
  albumCard: {width: 116, padding: 8, gap: 4, backgroundColor: '#EFF6FF', borderRadius: 12},
  albumCardActive: {borderWidth: 2, borderColor: '#0F766E'},
  albumCover: {width: 100, height: 64, borderRadius: 8, backgroundColor: '#BFDBFE'},
  albumCoverPlaceholder: {width: 100, height: 64, borderRadius: 8, backgroundColor: '#DBEAFE', alignItems: 'center', justifyContent: 'center'},
  albumName: {fontWeight: '700', color: '#0F3D56'},
  reactionRow: {flexDirection: 'row', gap: 8},
  reactionButton: {paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#EFF6FF', borderRadius: 16},
  reactionButtonActive: {backgroundColor: '#CCFBF1', borderWidth: 1, borderColor: '#0F766E'},
  assigneeChip: {paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#FFFFFF', borderRadius: 16},
  assigneeChipActive: {backgroundColor: '#CCFBF1', borderColor: '#0F766E'},
  assigneeText: {fontWeight: '600', color: '#1E40AF'},
  assigneeTextActive: {color: '#0F766E'},
  categoryButton: {flex: 1, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#FFFFFF', borderRadius: 10, paddingVertical: 10, alignItems: 'center'},
  categoryButtonActive: {backgroundColor: '#DBEAFE', borderColor: '#2563EB'},
  categoryText: {fontWeight: '600', color: '#1E40AF'},
  categoryTextActive: {color: '#1D4ED8'},
  proposal: {padding: 13, borderRadius: 12, backgroundColor: '#F0FDFA', borderLeftWidth: 4, borderLeftColor: '#14B8A6', gap: 6},
  distanceCard: {padding: 13, borderRadius: 12, backgroundColor: '#EFF6FF', borderLeftWidth: 4, borderLeftColor: '#2563EB', gap: 4},
  distanceValue: {fontWeight: '700', color: '#1D4ED8'},
  routeEstimate: {fontSize: 12, fontWeight: '700', color: '#0F766E'},
  packingItem: {flexDirection: 'row', alignItems: 'center', padding: 13, borderRadius: 12, backgroundColor: '#EFF6FF', gap: 10},
  packingGroup: {gap: 8, paddingTop: 4},
  checkmark: {fontSize: 22, color: '#2563EB'},
  statusAction: {color: '#0F766E', fontWeight: '700', fontSize: 12},
  packedText: {textDecorationLine: 'line-through', color: '#718096'},
  voteRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  voteButton: {paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: '#DBEAFE'},
  voteButtonActive: {backgroundColor: '#0F766E'},
  voteText: {fontWeight: '700', color: '#1E40AF'},
  voteTextActive: {color: '#FFFFFF'},
  member: {color: '#57534E', paddingVertical: 3}
});
