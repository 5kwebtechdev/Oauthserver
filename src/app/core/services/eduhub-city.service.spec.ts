import { EduHubCityService } from './eduhub-city.service';

describe('EduHubCityService state selection', () => {
  beforeEach(() => {
    localStorage.removeItem('superme_eduhub_city');
    localStorage.removeItem('superme_eduhub_state');
    sessionStorage.removeItem('superme_eduhub_auto_location');
  });

  afterEach(() => {
    localStorage.removeItem('superme_eduhub_city');
    localStorage.removeItem('superme_eduhub_state');
    sessionStorage.removeItem('superme_eduhub_auto_location');
  });

  it('starts without an invented location', () => {
    const location = new EduHubCityService();
    expect(location.filter).toEqual({});
    expect(location.hasSavedState()).toBeFalse();
  });

  it('sends only the selected state and persists it', () => {
    const location = new EduHubCityService();
    location.selectState('Jammu & Kashmir');
    expect(location.filter).toEqual({ state: 'Jammu & Kashmir' });
    expect(new EduHubCityService().filter).toEqual({ state: 'Jammu & Kashmir' });
  });

  it('lets an explicit legacy city override the selected state', () => {
    const location = new EduHubCityService();
    location.selectState('Gujarat');
    location.selectCity('Mumbai');
    expect(location.filter).toEqual({ city: 'Mumbai' });
    expect(location.state).toBe('');
  });

  it('publishes and restores a detected city when the resolver omits its state', () => {
    const location = new EduHubCityService();
    let updates = 0;
    const subscription = location.location$.subscribe(() => updates++);
    location.applyResolvedLocation({ city: 'Pune', state: '', source: 'device' });

    expect(updates).toBe(2);
    expect(location.city).toBe('Pune');
    expect(new EduHubCityService().filter).toEqual({ city: 'Pune' });
    expect(location.hasSavedState()).toBeFalse();
    subscription.unsubscribe();
  });

  it('uses resolved city and state together until the user manually selects a state', () => {
    const location = new EduHubCityService();
    location.applyResolvedLocation({ city: 'Mohali', state: 'Punjab', source: 'device' });
    expect(location.filter).toEqual({ state: 'Punjab', city: 'Mohali' });
    expect(new EduHubCityService().filter).toEqual({ state: 'Punjab', city: 'Mohali' });
    location.selectState('Punjab');
    expect(location.filter).toEqual({ state: 'Punjab' });
  });
});
