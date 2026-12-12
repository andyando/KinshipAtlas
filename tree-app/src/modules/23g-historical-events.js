// Historical events are contextual records, not facts about anyone in the tree.
const historicalEventsStorageKey = 'kinship-atlas:historical-events:v1';

// Only fields named in a citation have been checked against its source.
const historicalEventStarters = [
  { id: 'russian-invasion-east-prussia-1914', title: 'Russian Invasion of East Prussia', startDate: '1914-08', scope: 'Region', country: 'Germany, Prussia, Russian Empire, Russia, Poland, Lithuania', region: 'East Prussia', category: 'War', worldwideSignificant: false, citations: [{ sourceId: '1914-east-prussia-invasion', fields: [], notes: 'Source suggested by the user; its individual claims have not been independently checked.' }, { sourceId: 'wikipedia-russian-invasion-east-prussia', fields: ['title', 'startDate', 'region'], notes: 'The article dates the campaign to 17 August–14 September 1914 in East Prussia. Country labels are researcher-defined matching targets, not a sourced claim about modern borders.' }] },
  { id: 'treaty-of-versailles-1919', title: 'Treaty of Versailles', startDate: '1919-06-28', scope: 'International', country: 'Germany, France, United Kingdom, United States, Italy, Japan, Belgium, Poland, Czechoslovakia, Austria, Hungary, Ottoman Empire, Turkey', city: 'Versailles', category: 'Government', worldwideSignificant: true, citations: [{ sourceId: 'britannica-treaty-versailles-1919', fields: [], notes: 'Source suggested by the user; its individual claims have not been independently checked.' }, { sourceId: 'wikipedia-treaty-of-versailles', fields: ['title', 'startDate', 'city'], notes: 'The article dates the treaty signing to 28 June 1919 at Versailles. Country labels are researcher-defined matching targets, not a list of verified treaty parties.' }] },
  { id: 'east-prussian-evacuation-1944', title: 'East Prussian Evacuation', startDate: '1944', endDate: '1945', scope: 'Region', country: 'Germany, Prussia, Poland, Soviet Union, Russian Empire, Russia, Lithuania', region: 'East Prussia', category: 'Migration', worldwideSignificant: false, citations: [{ sourceId: 'britannica-east-prussia', fields: [], notes: 'Source suggested by the user; its individual claims have not been independently checked.' }, { sourceId: 'wikipedia-east-prussian-evacuation', fields: ['title', 'endDate', 'region'], notes: 'The article describes the main evacuation in January–March 1945, while reporting an estimate of 500,000 evacuated in late 1944. The end year is retained at year precision.', conflicts: [{ field: 'startDate', value: '1945-01', notes: 'The article gives January 1945 for the main evacuation but also reports earlier evacuations in late 1944.' }] }] },
  { id: 'siege-of-konigsberg-1945', title: 'Siege of Königsberg', startDate: '1945-04-06', endDate: '1945-04-09', scope: 'Local', country: 'Germany, Prussia, Soviet Union, Russian Empire, Russia', city: 'Königsberg', region: 'East Prussia', category: 'War', worldwideSignificant: false, citations: [{ sourceId: 'britannica-kaliningrad', fields: [], notes: 'Source suggested by the user; its individual claims have not been independently checked.' }, { sourceId: 'wikipedia-battle-of-konigsberg', fields: ['title', 'endDate', 'city'], notes: 'The article dates the final assault to 6–9 April 1945; the broader siege began earlier.', conflicts: [{ field: 'startDate', value: '1945-01', notes: 'The article describes the wider siege beginning in late January; 6 April marks the final assault.' }] }] },
  { id: 'soviet-annexation-northern-east-prussia', title: 'Soviet Annexation of Northern East Prussia', startDate: '1945', endDate: '1946', scope: 'Region', country: 'Germany, Prussia, Soviet Union, Russian Empire, Russia, Poland, Lithuania', region: 'Northern East Prussia', city: 'Königsberg / Kaliningrad', category: 'Government', worldwideSignificant: false, citations: [{ sourceId: 'britannica-kaliningrad', fields: [], notes: 'Source suggested by the user; its individual claims have not been independently checked.' }, { sourceId: 'wikipedia-kaliningrad-oblast', fields: ['startDate', 'region'], notes: 'The article describes the 1945 Potsdam agreement as provisional pending a final settlement and says Königsberg was added to the Russian SFSR and renamed in 1946. The supplied end year is not established as the end of annexation.' }] },
  { id: 'expulsion-germans-east-prussia', title: 'Expulsion of Germans from East Prussia', startDate: '1945', endDate: '1950', scope: 'Region', country: 'Germany, Prussia, Poland, Soviet Union, Russian Empire, Russia, Lithuania', region: 'East Prussia', category: 'Migration', worldwideSignificant: false, citations: [{ sourceId: 'wikipedia-flight-expulsion-germans', fields: ['title', 'region'], notes: 'The article covers flight and expulsions across several regions in 1944–1950, including East Prussia; it does not establish 1945 or 1950 as the exact boundaries for East Prussia alone.' }] },
  { id: 'second-boer-war', title: 'Second Boer War', startDate: '1899-10-11', endDate: '1902-05-31', scope: 'International', region: 'Southern Africa', category: 'War', description: 'War between the British Empire and the South African Republic and Orange Free State.', citations: [{ sourceId: 'wikipedia-second-boer-war', fields: ['title', 'startDate', 'endDate', 'region', 'description'], notes: 'The article dates the war to 11 October 1899–31 May 1902 and locates it in Southern Africa. This regional label is not a modern country or a claim of personal participation.' }, { sourceId: 'awm-boer-war', fields: ['endDate', 'description'], notes: 'The memorial dates the end to 31 May 1902 and describes British and Boer forces and Australian contingents. Participation by a person is not inferred.' }] },
  { id: 'konigsberg-november-pogrom-1938', title: 'November pogrom in Königsberg', startDate: '1938-11', endDate: '1938-11', scope: 'Local', country: 'Germany', stateProvince: 'East Prussia', city: 'Königsberg', category: 'Persecution', description: 'The Königsberg synagogue was destroyed during the November pogrom. The National Holocaust Centre describes the subsequent exclusion of Jewish businesses, including a family textile company in Königsberg.', citations: [{ sourceId: 'wikipedia-konigsberg-synagogue', fields: ['title', 'startDate', 'endDate', 'country', 'stateProvince', 'city', 'description'], notes: 'The article identifies Königsberg, East Prussia, in Germany at the time, and dates the synagogue destruction to November 1938. Month precision is retained; no local day or present-day nationality is inferred.' }, { sourceId: 'nhcm-november-pogrom-consequences', fields: ['city', 'description'], notes: 'The museum identifies a textile company in Königsberg and discusses the closure of Jewish companies after the November Pogrom. It does not establish a day for the local pogrom.' }, { sourceId: 'nhcm-november-pogrom', fields: [], notes: 'For broader context, the museum describes violence across Germany on 7–13 November 1938 and mass arrests on the night of 9 November. These are not substituted for the local month-precision date.' }] },
  { id: 'seven-years-war', title: "Seven Years' War", startDate: '1756', endDate: '1763', scope: 'International', region: 'Europe, North America and India', category: 'War', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'endDate', 'region'], notes: 'The source gives years and names these regions; no exact days are asserted.' }] },
  { id: 'global-industrial-revolution', title: 'Industrial Revolution', startDate: '1760-01-01', endDate: '1840-12-31', scope: 'Global', country: 'Multiple', category: 'Industrial', impactTypes: ['Occupation', 'Migration', 'Transportation', 'Urbanisation'], description: 'Transition from agrarian economies to industrial manufacturing.', defaultImpactCommentary: ['Employment changes', 'Urban migration', 'Occupational transitions'], citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'description'], notes: 'The source describes a British beginning around 1760, not the supplied exact dates or a defined global end.' }, { sourceId: 'history-industrial-revolution', fields: ['title', 'description'], notes: 'Different definitions of the period are used.', conflicts: [{ field: 'startDate', value: '1830s–1840s', notes: 'This source describes industrialisation beginning in earnest in Britain by this period, while also noting earlier innovations.' }] }] },
  { id: 'american-revolutionary-war', title: 'American Revolution', startDate: '1775', endDate: '1783', scope: 'Region', region: 'Thirteen British colonies', category: 'War', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'endDate', 'region'], notes: 'The source gives years for the revolution and refers to the thirteen colonies.' }] },
  { id: 'french-revolution-1789', title: 'French Revolution begins', startDate: '1789', scope: 'Country', country: 'France', category: 'Political', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'country'], notes: 'The source places the revolution in France in 1789; no exact day or end is asserted.' }] },
  { id: 'haitian-revolution', title: 'Haitian Revolution', startDate: '1791', endDate: '1804', scope: 'Region', region: 'Saint-Domingue', category: 'Political', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'endDate', 'region'], notes: 'The source gives years and identifies the French colony of Saint-Domingue.' }] },
  { id: 'napoleonic-wars', title: 'Napoleonic Wars', startDate: '1803-01-01', endDate: '1815-06-18', scope: 'International', country: 'Europe', category: 'War', impactTypes: ['Military', 'Migration', 'Government'], description: "Series of conflicts involving Napoleon's French Empire.", citations: [{ sourceId: 'preply-famous-events', fields: ['title'], notes: 'The source gives 1803–1815 and describes European campaigns; it does not establish the supplied exact boundaries.' }] },
  { id: 'british-slave-trade-ban', title: 'British abolition of the slave trade', startDate: '1807', scope: 'Country', country: 'Britain', category: 'Law', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'country'], notes: 'The source gives 1807 for the British ban; slavery itself continued.' }] },
  { id: 'opium-wars', title: 'Opium Wars', startDate: '1839', endDate: '1860', scope: 'Country', country: 'China', category: 'War', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The source gives the outer years of the wars; they were separate conflicts, not one continuous war.' }] },
  { id: 'irish-famine', title: 'Great Irish Famine', startDate: '1845-01-01', endDate: '1852-12-31', scope: 'National', country: 'Ireland', category: 'Population', impactTypes: ['Migration', 'Population Change', 'Economic'], description: 'Potato blight caused famine, mortality and large-scale emigration.', citations: [{ sourceId: 'wikipedia-irish-famine', fields: ['title', 'country'], notes: 'The article gives 1845–1852 and discusses starvation, blight and emigration; it does not establish the supplied exact day boundaries. Ireland here describes the island, not a modern citizenship.' }] },
  { id: 'cataraqui-strikes-reef', title: 'Cataraqui strikes a reef off King Island', startDate: '1845-08-04', scope: 'Local', region: 'King Island, Bass Strait', category: 'Transportation', description: 'The emigrant ship Cataraqui struck a reef off King Island.', citations: [{ sourceId: 'nma-cataraqui', fields: ['title', 'startDate', 'region', 'description'], notes: 'The museum dates the ship striking the reef to 4 August 1845. No country or event end date has been inferred.' }] },
  { id: 'german-revolutions-1848', title: 'German Revolutions of 1848', startDate: '1848-03-01', endDate: '1849-07-31', scope: 'National', country: 'German States', category: 'Political', impactTypes: ['Political', 'Migration', 'Government'], description: 'Series of liberal and nationalist uprisings across German states.', citations: [{ sourceId: 'preply-famous-events', fields: ['title'], notes: 'The source places uprisings in Germany in 1848; it does not establish the supplied exact dates or geographic extent.' }] },
  { id: 'australian-gold-rush', title: 'Australian Gold Rushes', startDate: '1851-01-01', endDate: '1900-12-31', scope: 'National', country: 'Australia', category: 'Economic', impactTypes: ['Migration', 'Occupation', 'Settlement'], description: 'Gold discoveries attracted migrants from around the world.', citations: [{ sourceId: 'nma-eureka', fields: ['title', 'description'], notes: 'The museum discusses discoveries in 1851 and migration; it does not establish the supplied exact start or end dates.' }] },
  { id: 'kanagawa-treaty-1854', title: 'Treaty of Peace and Amity at Kanagawa', startDate: '1854-03-31', scope: 'Local', country: 'Japan', region: 'Kanagawa', category: 'Government', citations: [{ sourceId: 'state-dept-japan', fields: ['title', 'startDate', 'country', 'region'], notes: 'The source identifies Kanagawa, Japan, and dates the treaty signing to 31 March 1854.' }] },
  { id: 'eureka-flag-raised', title: 'Eureka flag raised at Bakery Hill', startDate: '1854-11-29', scope: 'Local', stateProvince: 'Victoria', city: 'Ballarat', region: 'Bakery Hill', category: 'Political', citations: [{ sourceId: 'nma-eureka', fields: ['title', 'startDate', 'stateProvince', 'city', 'region'], notes: 'The museum dates the raising of the Southern Cross flag at Bakery Hill, Ballarat, to 29 November 1854.' }] },
  { id: 'eureka-stockade-attack', title: 'Attack on the Eureka Stockade', startDate: '1854-12-03', scope: 'Local', stateProvince: 'Victoria', city: 'Ballarat', category: 'Political', citations: [{ sourceId: 'nma-eureka', fields: ['title', 'startDate', 'stateProvince', 'city'], notes: 'The museum dates the government attack to 3 December 1854 and identifies Ballarat in Victoria. No modern country is inferred.' }] },
  { id: 'american-civil-war', title: 'American Civil War', startDate: '1861-04-12', endDate: '1865-05-26', scope: 'National', country: 'United States', category: 'War', impactTypes: ['Military', 'Population Change'], description: 'Civil conflict between Union and Confederate states.', citations: [{ sourceId: 'nps-civil-war-facts', fields: ['title', 'description'], notes: 'The park service describes the Union and Confederacy and gives the years 1861–1865; this source does not establish exact dates.' }, { sourceId: 'nps-fort-sumter-history', fields: ['startDate'], notes: 'The park service dates the first shots of the Civil War to 12 April 1861.' }] },
  { id: 'fort-sumter-first-shots', title: 'First shots at Fort Sumter', startDate: '1861-04-12', endDate: '1861-04-12', scope: 'Local', country: 'United States', stateProvince: 'South Carolina', region: 'Charleston Harbor', category: 'War', description: 'Confederate forces fired on Federal troops at Fort Sumter.', citations: [{ sourceId: 'nps-fort-sumter-history', fields: ['title', 'startDate', 'endDate', 'description', 'region'], notes: 'The park service identifies the first shots, date, and Charleston Harbor location.' }, { sourceId: 'nps-fort-sumter-directions', fields: ['region', 'stateProvince', 'country'], notes: 'The park service places Fort Sumter in Charleston Harbor and identifies its South Carolina ferry departure points.' }] },
  { id: 'german-unification', title: 'German Unification', startDate: '1871-01-18', endDate: '1871-01-18', scope: 'National', country: 'Germany', category: 'Government', impactTypes: ['Political', 'Migration'], description: 'Formation of the German Empire under Prussian leadership.', citations: [{ sourceId: 'state-dept-germany', fields: ['title', 'startDate', 'endDate', 'country', 'description'], notes: 'The source dates the establishment of the German Empire to 18 January 1871 and identifies the Prussian king as emperor.' }] },
  { id: 'federation-australia', title: 'Federation of Australia', startDate: '1901-01-01', endDate: '1901-01-01', scope: 'National', country: 'Australia', category: 'Government', impactTypes: ['Government', 'Population Change'], description: 'Australian colonies united to form the Commonwealth of Australia.', citations: [{ sourceId: 'nma-federation', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The museum dates the inauguration of the Commonwealth to 1 January 1901.' }] },
  { id: 'world-war-i', title: 'World War I', startDate: '1914-07-28', endDate: '1918-11-11', scope: 'Global', worldwideSignificant: true, country: 'Multiple', category: 'War', impactTypes: ['Military', 'Migration', 'Economic'], description: 'Global conflict involving major powers.', citations: [{ sourceId: 'iwm-first-world-war-outbreak', fields: ['startDate'], notes: 'The museum dates Austria-Hungary’s declaration of war on Serbia to 28 July 1914, in an escalating conflict that became a global war.' }, { sourceId: 'awm-first-world-war', fields: ['title', 'endDate'], notes: 'The memorial dates Germany’s armistice to 11 November 1918; other fronts and peace processes had different dates.' }] },
  { id: 'trans-australian-railway-completion', title: 'Completion of the Trans-Australian Railway', startDate: '1917-10-17', scope: 'Country', country: 'Australia', region: 'South Australia and Western Australia', category: 'Infrastructure', description: 'The railway between Port Augusta and Kalgoorlie was completed.', citations: [{ sourceId: 'nma-trans-australian-railway', fields: ['title', 'startDate', 'country', 'region', 'description'], notes: 'The museum dates completion to 17 October 1917 and identifies the two states.' }] },
  { id: 'spanish-flu', title: 'Spanish Influenza Pandemic', startDate: '1918-01-01', endDate: '1920-12-31', scope: 'Global', country: 'Multiple', category: 'Pandemic', impactTypes: ['Health', 'Population Change'], description: 'Worldwide influenza pandemic following World War I.', citations: [{ sourceId: 'wikipedia-spanish-flu', fields: ['title', 'scope'], notes: 'The article identifies a global 1918–1920 influenza pandemic.', conflicts: [{ field: 'startDate', value: '1918-02', notes: 'The article infobox gives February 1918; its narrative discusses earliest probable documented cases in March.' }, { field: 'endDate', value: '1920-04', notes: 'The article infobox gives April 1920 rather than the supplied exact December date.' }, { field: 'description', value: 'The pandemic began during World War I.', notes: 'The supplied description places it after the war, but the article gives cases in 1918.' }] }] },
  { id: 'great-depression', title: 'Great Depression', startDate: '1929-10-29', endDate: '1939-09-01', scope: 'Global', country: 'Multiple', category: 'Economic', impactTypes: ['Occupation', 'Migration', 'Economic'], description: 'Global economic downturn affecting employment and migration.', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'scope'], notes: 'The source discusses a global economic collapse beginning with the 1929 crash; it does not establish the supplied exact start or end dates.' }] },
  { id: 'japan-invades-china-1937', title: 'Japanese invasion of China', startDate: '1937-07-07', scope: 'Country', country: 'China', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion to 7 July 1937.' }] },
  { id: 'anschluss-1938', title: 'Annexation of Austria', startDate: '1938-03-11', endDate: '1938-03-13', scope: 'Country', country: 'Austria', category: 'Government', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The museum dates the Anschluss to 11–13 March 1938.' }] },
  { id: 'italy-invades-albania-1939', title: 'Italian invasion of Albania', startDate: '1939-04-07', endDate: '1939-04-15', scope: 'Country', country: 'Albania', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The museum dates the invasion and annexation to 7–15 April 1939.' }] },
  { id: 'germany-invades-poland-1939', title: 'German invasion of Poland', startDate: '1939-09-01', scope: 'Country', country: 'Poland', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion to 1 September 1939.' }] },
  { id: 'soviet-invasion-poland-1939', title: 'Soviet invasion of eastern Poland', startDate: '1939-09-17', scope: 'Country', country: 'Poland', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion to 17 September 1939.' }] },
  { id: 'winter-war-1939', title: 'Winter War in Finland', startDate: '1939-11-30', endDate: '1940-03-12', scope: 'Country', country: 'Finland', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The museum dates the Winter War to 30 November 1939–12 March 1940.' }] },
  { id: 'germany-invades-denmark-1940', title: 'German invasion of Denmark', startDate: '1940-04-09', scope: 'Country', country: 'Denmark', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion to 9 April 1940.' }] },
  { id: 'germany-invades-norway-1940', title: 'German invasion of Norway', startDate: '1940-04-09', scope: 'Country', country: 'Norway', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion to 9 April 1940.' }] },
  { id: 'netherlands-surrender-1940', title: 'Netherlands surrender', startDate: '1940-05-14', scope: 'Country', country: 'Netherlands', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the surrender to 14 May 1940.' }] },
  { id: 'france-armistice-1940', title: 'French armistice with Germany', startDate: '1940-06-22', scope: 'Country', country: 'France', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the armistice to 22 June 1940.' }] },
  { id: 'normandy-landings-1944', title: 'Normandy landings', startDate: '1944-06-06', scope: 'Region', country: 'France', region: 'Normandy', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country', 'region'], notes: 'The museum dates the landings in Normandy, France, to 6 June 1944.' }] },
  { id: 'world-war-ii', title: 'World War II', startDate: '1939-09-01', endDate: '1945-09-02', scope: 'Global', worldwideSignificant: true, country: 'Multiple', category: 'War', impactTypes: ['Military', 'Migration', 'Economic'], description: 'Global conflict involving most nations.', citations: [{ sourceId: 'ushmm-world-war-ii-europe', fields: [], notes: 'The museum dates the beginning of World War II in Europe to 1 September 1939.' }, { sourceId: 'ushmm-world-war-ii-timeline', fields: ['startDate', 'endDate'], notes: 'The museum dates the invasion of Poland and beginning of the war in Europe to 1 September 1939, and Japan’s formal surrender to 2 September 1945; other theatres began or ended at different times.' }] },
  { id: 'un-san-francisco-conference', title: 'United Nations conference in San Francisco', startDate: '1945-04-25', endDate: '1945-06-26', scope: 'Local', stateProvince: 'California', city: 'San Francisco', category: 'Government', citations: [{ sourceId: 'un-history', fields: ['title', 'startDate', 'endDate', 'stateProvince', 'city'], notes: 'The UN gives these dates and identifies San Francisco, California.' }] },
  { id: 'united-nations-founded', title: 'United Nations established', startDate: '1945-10-24', scope: 'Global', category: 'Government', citations: [{ sourceId: 'un-history', fields: ['title', 'startDate', 'scope'], notes: 'The UN dates its establishment following ratification of the charter to 24 October 1945.' }] },
  { id: 'postwar-immigration-drive-announced', title: 'Australian postwar immigration drive announced', startDate: '1945', scope: 'Country', country: 'Australia', category: 'Migration', citations: [{ sourceId: 'nma-postwar-immigration', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the Australian government announcement to 1945 without establishing an exact day.' }] },
  { id: 'post-war-migration', title: 'Australian Post-War Migration Program', startDate: '1945-01-01', endDate: '1975-12-31', scope: 'National', country: 'Australia', category: 'Migration', impactTypes: ['Migration', 'Settlement'], description: 'Major assisted migration schemes after World War II.', citations: [{ sourceId: 'nma-postwar-immigration', fields: ['title', 'country', 'description'], notes: 'The museum describes the Australian postwar immigration drive from 1945 and assisted migration; it does not establish the supplied exact boundaries.' }] },
  { id: 'india-interim-government-1946', title: 'Interim Government of India formed', startDate: '1946-09-02', scope: 'Region', region: 'India', category: 'Government', citations: [{ sourceId: 'state-dept-india', fields: ['title', 'startDate', 'region'], notes: 'The source dates formation to 2 September 1946, before formal independence.' }] },
  { id: 'india-independence-1947', title: 'Independence of the Union of India', startDate: '1947-08-15', scope: 'Country', country: 'India', category: 'Government', citations: [{ sourceId: 'state-dept-india', fields: ['title', 'startDate', 'country'], notes: 'The source identifies 15 August 1947 as the date the Union of India became independent.' }] },
  { id: 'cold-war', title: 'Cold War', startDate: '1947-03-12', endDate: '1991-12-26', scope: 'Global', country: 'Multiple', category: 'Political', impactTypes: ['Military', 'Migration', 'Government'], description: 'Geopolitical rivalry between major world powers.', citations: [{ sourceId: 'state-dept-containment', fields: ['title'], notes: 'The source gives 1947–1989 without day precision; it does not verify the supplied start date.', conflicts: [{ field: 'endDate', value: '1989', notes: 'The source describes a different end year; definitions of the period can vary.' }] }, { sourceId: 'preply-famous-events', fields: ['title', 'scope', 'description'], notes: 'The source gives 1947–1991 without exact day precision.' }] },
  { id: 'us-civil-rights-movement', title: 'United States civil rights movement', startDate: '1954', endDate: '1968', scope: 'Country', country: 'United States', category: 'Political', citations: [{ sourceId: 'preply-famous-events', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The source uses 1954–1968 for this movement; other periodizations are possible.' }] },
  { id: 'moon-landing', title: 'Apollo 11 Moon Landing', startDate: '1969-07-20', endDate: '1969-07-20', scope: 'Global', country: 'United States', category: 'Technology', impactTypes: ['Education', 'Technology'], description: 'First human landing on the Moon.', citations: [{ sourceId: 'nasa-apollo-11', fields: ['title', 'startDate', 'endDate'], notes: 'NASA describes the lunar landing on 20 July 1969. The supplied United States field is not the landing location and does not establish personal relevance.' }] },
  { id: 'internet-era', title: 'Internet Era', startDate: '1990-01-01', endDate: '2100-12-31', scope: 'Global', country: 'Multiple', category: 'Technology', impactTypes: ['Technology', 'Occupation', 'Communication'], description: 'Expansion of internet-based communication and services.' },
  { id: 'poland-first-partition', title: 'First Partition of Poland', startDate: '1772', scope: 'Region', region: 'Poland', category: 'Government', citations: [{ sourceId: 'state-dept-poland', fields: ['title', 'startDate', 'region'], notes: 'The source dates the first partition to 1772. This historic region is not a claim about a person’s nationality.' }] },
  { id: 'poland-constitution-1791', title: 'Polish Constitution of 1791', startDate: '1791', scope: 'Region', region: 'Poland', category: 'Government', citations: [{ sourceId: 'state-dept-poland', fields: ['title', 'startDate', 'region'], notes: 'The source identifies a Polish constitution in 1791 without a specific day.' }] },
  { id: 'poland-second-partition', title: 'Second Partition of Poland', startDate: '1793', scope: 'Region', region: 'Poland', category: 'Government', citations: [{ sourceId: 'state-dept-poland', fields: ['title', 'startDate', 'region'], notes: 'The source dates the second partition to 1793.' }] },
  { id: 'poland-third-partition', title: 'Third Partition of Poland', startDate: '1795', scope: 'Region', region: 'Poland', category: 'Government', citations: [{ sourceId: 'state-dept-poland', fields: ['title', 'startDate', 'region'], notes: 'The source dates the third partition to 1795.' }] },
  { id: 'netherlands-french-control', title: 'Netherlands annexed to the French Empire', startDate: '1810', endDate: '1814', scope: 'Country', country: 'Netherlands', category: 'Government', citations: [{ sourceId: 'state-dept-netherlands', fields: ['title', 'startDate', 'endDate', 'country'], notes: 'The source describes French control from 1810 to 1814; exact days are not asserted.' }] },
  { id: 'waitangi-first-signing', title: 'First signing of the Treaty of Waitangi', startDate: '1840-02-06', scope: 'Local', region: 'Waitangi, Bay of Islands', category: 'Indigenous History', citations: [{ sourceId: 'nzhistory-treaty', fields: ['title', 'startDate', 'region'], notes: 'The source identifies the first signing at Waitangi on 6 February 1840; later signatures followed. The Māori and English texts differ.' }] },
  { id: 'nz-british-sovereignty-proclaimed', title: 'British sovereignty proclaimed over New Zealand', startDate: '1840-05-21', scope: 'Region', region: 'New Zealand', category: 'Government', citations: [{ sourceId: 'nzhistory-treaty', fields: ['title', 'startDate', 'region'], notes: 'The source dates the British proclamation to 21 May 1840. It records differing Māori and British understandings of the Treaty.' }] },
  { id: 'canadian-confederation-1867', title: 'Dominion of Canada formed', startDate: '1867', scope: 'Country', country: 'Canada', category: 'Government', citations: [{ sourceId: 'state-dept-canada', fields: ['title', 'startDate', 'country'], notes: 'The source gives the year the Dominion formed, without an exact date.' }] },
  { id: 'nz-electoral-act-1893', title: 'New Zealand Electoral Act grants women the vote', startDate: '1893-09-19', scope: 'Country', country: 'New Zealand', category: 'Law', citations: [{ sourceId: 'nzhistory-suffrage-milestones', fields: ['title', 'startDate', 'country'], notes: 'The source records assent on 19 September and notes exclusions including some non-citizens and institutionalised people.' }] },
  { id: 'south-australia-suffrage-1894', title: 'South Australian adult suffrage legislation passed', startDate: '1894-12-18', scope: 'Region', region: 'South Australia', category: 'Law', citations: [{ sourceId: 'nma-womens-suffrage', fields: ['title', 'startDate', 'region'], notes: 'The museum dates passage of the Constitutional Amendment (Adult Suffrage) Act to 18 December 1894 in the colony of South Australia.' }] },
  { id: 'australia-immigration-restriction-act', title: 'Immigration Restriction Act becomes law', startDate: '1901-12-23', scope: 'Country', country: 'Australia', category: 'Migration', citations: [{ sourceId: 'nma-white-australia', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the Act to 23 December 1901 and explains its discriminatory immigration restrictions.' }] },
  { id: 'new-zealand-dominion-status', title: 'New Zealand becomes a dominion', startDate: '1907-09-26', scope: 'Country', country: 'New Zealand', category: 'Government', citations: [{ sourceId: 'state-dept-new-zealand', fields: ['title', 'startDate', 'country'], notes: 'The source dates the colony’s change in constitutional status to 26 September 1907; external affairs remained under British control.' }] },
  { id: 'union-south-africa-1910', title: 'Union of South Africa formed', startDate: '1910-05-31', scope: 'Country', country: 'South Africa', category: 'Government', citations: [{ sourceId: 'state-dept-south-africa', fields: ['title', 'startDate', 'country'], notes: 'The source dates the union of four colonies to 31 May 1910.' }] },
  { id: 'nz-womens-parliamentary-rights-1919', title: 'New Zealand women gain the right to stand for Parliament', startDate: '1919', scope: 'Country', country: 'New Zealand', category: 'Law', citations: [{ sourceId: 'nzhistory-suffrage-milestones', fields: ['title', 'startDate', 'country'], notes: 'The source dates the Women’s Parliamentary Rights Act to 1919 without specifying the day.' }] },
  { id: 'nz-first-woman-mp-1933', title: 'First woman elected to New Zealand Parliament', startDate: '1933', scope: 'Country', country: 'New Zealand', region: 'Lyttelton', category: 'Government', citations: [{ sourceId: 'nzhistory-suffrage-milestones', fields: ['title', 'startDate', 'country', 'region'], notes: 'The source identifies the 1933 Lyttelton by-election.' }] },
  { id: 'warsaw-surrender-1939', title: 'Warsaw surrenders to German forces', startDate: '1939-09-28', endDate: '1939-09-29', scope: 'Local', city: 'Warsaw', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'city'], notes: 'The museum gives 28–29 September 1939 for the surrender and German occupation of Warsaw.' }] },
  { id: 'luxembourg-occupation-1940', title: 'German occupation of Luxembourg begins', startDate: '1940-05-10', scope: 'Country', country: 'Luxembourg', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the occupation to 10 May 1940.' }] },
  { id: 'belgium-surrender-1940', title: 'Belgium surrenders', startDate: '1940-05-28', scope: 'Country', country: 'Belgium', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the surrender to 28 May 1940.' }] },
  { id: 'battle-of-britain-1940', title: 'Battle of Britain', startDate: '1940-07-10', endDate: '1940-10-31', scope: 'Region', region: 'Britain', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'region'], notes: 'The museum dates the Battle of Britain from 10 July to 31 October 1940.' }] },
  { id: 'italy-invades-greece-1940', title: 'Italian invasion of Greece', startDate: '1940-10-28', scope: 'Country', country: 'Greece', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country'], notes: 'The museum dates the invasion from Albania to 28 October 1940.' }] },
  { id: 'cologne-bombing-1942', title: 'British bombing of Cologne', startDate: '1942-05-30', scope: 'Local', country: 'Germany', city: 'Cologne', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country', 'city'], notes: 'The museum dates the bombing of Köln (Cologne) to 30 May 1942.' }] },
  { id: 'allied-landing-sicily-1943', title: 'Allied landings in Sicily', startDate: '1943-07-10', scope: 'Region', region: 'Sicily', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'region'], notes: 'The museum dates the US and British landings to 10 July 1943.' }] },
  { id: 'allied-liberation-rome-1944', title: 'Allied forces enter Rome', startDate: '1944-06-04', scope: 'Local', city: 'Rome', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'city'], notes: 'The museum dates the liberation of Rome to 4 June 1944.' }] },
  { id: 'warsaw-uprising-1944', title: 'Warsaw Uprising', startDate: '1944-08-01', endDate: '1944-10-05', scope: 'Local', city: 'Warsaw', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'endDate', 'city'], notes: 'The museum dates the Home Army uprising and surrender in Warsaw to 1 August–5 October 1944.' }] },
  { id: 'allied-landing-southern-france-1944', title: 'Allied landings in southern France', startDate: '1944-08-15', scope: 'Region', country: 'France', region: 'Near Nice', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'country', 'region'], notes: 'The museum dates the landings near Nice in southern France to 15 August 1944.' }] },
  { id: 'free-french-enter-paris-1944', title: 'Free French forces enter Paris', startDate: '1944-08-25', scope: 'Local', city: 'Paris', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'city'], notes: 'The museum dates their entry into Paris to 25 August 1944.' }] },
  { id: 'rhine-crossing-remagen-1945', title: 'US forces cross the Rhine at Remagen', startDate: '1945-03-07', scope: 'Local', region: 'Rhine River', city: 'Remagen', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'region', 'city'], notes: 'The museum dates the crossing to 7 March 1945.' }] },
  { id: 'german-surrender-reims-1945', title: 'German surrender signed at Reims', startDate: '1945-05-07', scope: 'Local', city: 'Reims', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'city'], notes: 'The museum distinguishes the signing on 7 May from the surrender taking effect on 8 May.' }] },
  { id: 'hiroshima-atomic-bombing-1945', title: 'Atomic bombing of Hiroshima', startDate: '1945-08-06', scope: 'Local', city: 'Hiroshima', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'city'], notes: 'The museum dates the bombing to 6 August 1945.' }] },
  { id: 'nagasaki-atomic-bombing-1945', title: 'Atomic bombing of Nagasaki', startDate: '1945-08-09', scope: 'Local', city: 'Nagasaki', category: 'War', citations: [{ sourceId: 'ushmm-world-war-ii-timeline', fields: ['title', 'startDate', 'city'], notes: 'The museum dates the bombing to 9 August 1945.' }] },
  { id: 'nz-westminster-adoption-1947', title: 'New Zealand adopts the Statute of Westminster', startDate: '1947-11-25', scope: 'Country', country: 'New Zealand', category: 'Law', citations: [{ sourceId: 'state-dept-new-zealand', fields: ['title', 'startDate', 'country'], notes: 'The source dates the adoption act becoming law to 25 November 1947.' }] },
  { id: 'nz-first-maori-woman-mp-1949', title: 'First Māori woman elected to New Zealand Parliament', startDate: '1949', scope: 'Country', country: 'New Zealand', region: 'Western Māori electorate', category: 'Government', citations: [{ sourceId: 'nzhistory-suffrage-milestones', fields: ['title', 'startDate', 'country', 'region'], notes: 'The source identifies the first Māori woman MP and her 1949 Western Māori seat.' }] },
  { id: 'south-africa-republic-1961', title: 'Republic of South Africa declared', startDate: '1961-05-31', scope: 'Country', country: 'South Africa', category: 'Government', citations: [{ sourceId: 'state-dept-south-africa', fields: ['title', 'startDate', 'country'], notes: 'The source dates the declaration to 31 May 1961.' }] },
  { id: 'covid-19-pandemic', title: 'COVID-19 Pandemic', startDate: '2019-12', scope: 'Global', country: 'Multiple', category: 'Pandemic', worldwideSignificant: true, description: 'Worldwide outbreak of COVID-19; the World Health Organization described it as a pandemic on 11 March 2020.', citations: [{ sourceId: 'wikipedia-covid-19-pandemic', fields: ['title', 'startDate', 'scope', 'description'], notes: 'The article identifies the first outbreak in December 2019 and the WHO pandemic description on 11 March 2020. The start date refers to the outbreak, not the date of the pandemic description. No end date is asserted; the 2023 end of the international health emergency did not establish the end of COVID-19.' }] }
];

const historicalSourceStarters = [
  { id: 'wikipedia-covid-19-pandemic', title: 'COVID-19 pandemic', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/COVID-19_pandemic', accessDate: '2026-12-07' },
  { id: 'wikipedia-russian-invasion-east-prussia', title: 'Russian invasion of East Prussia (1914)', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Russian_invasion_of_East_Prussia_(1914)', accessDate: '2026-12-07' },
  { id: 'wikipedia-treaty-of-versailles', title: 'Treaty of Versailles', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Treaty_of_Versailles', accessDate: '2026-12-07' },
  { id: 'wikipedia-east-prussian-evacuation', title: 'Evacuation of East Prussia', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Evacuation_of_East_Prussia', accessDate: '2026-12-07' },
  { id: 'wikipedia-battle-of-konigsberg', title: 'Battle of Königsberg', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Battle_of_K%C3%B6nigsberg', accessDate: '2026-12-07' },
  { id: 'wikipedia-kaliningrad-oblast', title: 'Kaliningrad Oblast', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Kaliningrad_Oblast', accessDate: '2026-12-07' },
  { id: 'wikipedia-flight-expulsion-germans', title: 'Flight and expulsion of Germans during and after World War II', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Flight_and_expulsion_of_Germans_(1944%E2%80%931950)', accessDate: '2026-12-07' },
  { id: '1914-east-prussia-invasion', title: 'Invasion of East Prussia', publisher: '1914-1918 Online', url: 'https://encyclopedia.1914-1918-online.net/article/invasion_of_east_prussia', notes: 'Suggested by the user; not independently checked.' },
  { id: 'britannica-treaty-versailles-1919', title: 'Treaty of Versailles', publisher: 'Britannica', url: 'https://www.britannica.com/event/Treaty-of-Versailles-1919', notes: 'Suggested by the user; not independently checked.' },
  { id: 'britannica-east-prussia', title: 'East Prussia', publisher: 'Britannica', url: 'https://www.britannica.com/place/East-Prussia', notes: 'Suggested by the user; not independently checked.' },
  { id: 'britannica-kaliningrad', title: 'Kaliningrad', publisher: 'Britannica', url: 'https://www.britannica.com/place/Kaliningrad', notes: 'Suggested by the user; not independently checked.' },
  { id: 'wikipedia-second-boer-war', title: 'Second Boer War', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Second_Boer_War', accessDate: '2026-12-05' },
  { id: 'awm-boer-war', title: 'Australia and the Boer War, 1899–1902', publisher: 'Australian War Memorial', url: 'https://www.awm.gov.au/articles/atwar/boer', accessDate: '2026-12-05' },
  { id: 'wikipedia-konigsberg-synagogue', title: 'Königsberg Synagogue', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/K%C3%B6nigsberg_Synagogue', accessDate: '2026-12-05' },
  { id: 'nhcm-november-pogrom-consequences', title: 'Consequences of the November Pogrom', publisher: 'The National Holocaust Centre and Museum', url: 'https://journey.holocaust.org.uk/topic/consequences-of-the-november-pogrom/', accessDate: '2026-12-05' },
  { id: 'nhcm-november-pogrom', title: 'November Pogrom', publisher: 'The National Holocaust Centre and Museum', url: 'https://journey.holocaust.org.uk/topic/november-pogrom/', accessDate: '2026-12-05' },
  { id: 'iwm-first-world-war-outbreak', title: 'Outbreak of the First World War', publisher: 'Imperial War Museums', url: 'https://www.iwm.org.uk/history/first-world-war/outbreak', accessDate: '2026-12-04' },
  { id: 'nma-federation', title: 'Federation', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/federation', accessDate: '2026-12-04' },
  { id: 'nma-cataraqui', title: 'Cataraqui shipwreck', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/cataraqui-shipwreck', accessDate: '2026-12-04' },
  { id: 'nma-eureka', title: 'Eureka Stockade', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/eureka-stockade', accessDate: '2026-12-04' },
  { id: 'nma-postwar-immigration', title: 'Postwar immigration drive', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/postwar-immigration-drive', accessDate: '2026-12-04' },
  { id: 'nma-womens-suffrage', title: 'Women’s suffrage', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/womens-suffrage', accessDate: '2026-12-04' },
  { id: 'nma-white-australia', title: 'White Australia policy', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/white-australia-policy', accessDate: '2026-12-04' },
  { id: 'nma-trans-australian-railway', title: 'Trans-Australian Railway', publisher: 'National Museum of Australia', url: 'https://www.nma.gov.au/defining-moments/resources/trans-australian-railway', accessDate: '2026-12-04' },
  { id: 'ushmm-world-war-ii-europe', title: 'World War II in Europe', publisher: 'United States Holocaust Memorial Museum', url: 'https://encyclopedia.ushmm.org/content/en/article/world-war-ii-in-europe', accessDate: '2026-12-04' },
  { id: 'ushmm-world-war-ii-timeline', title: 'World War II Dates and Timeline', publisher: 'United States Holocaust Memorial Museum', url: 'https://encyclopedia.ushmm.org/content/en/article/world-war-ii-key-dates', accessDate: '2026-12-04' },
  { id: 'state-dept-containment', title: 'Kennan and Containment, 1947', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/milestones/1945-1952/kennan', accessDate: '2026-12-04', notes: 'The publisher notes that this series has been retired and is no longer maintained.' },
  { id: 'state-dept-germany', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: Germany', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/germany', accessDate: '2026-12-04' },
  { id: 'state-dept-india', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: India', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/india', accessDate: '2026-12-04' },
  { id: 'state-dept-japan', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: Japan', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/japan', accessDate: '2026-12-04' },
  { id: 'state-dept-poland', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: Poland', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/poland', accessDate: '2026-12-04' },
  { id: 'state-dept-netherlands', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: The Netherlands', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/netherlands', accessDate: '2026-12-04' },
  { id: 'state-dept-canada', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: Canada', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/canada', accessDate: '2026-12-04' },
  { id: 'state-dept-new-zealand', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: New Zealand', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/new-zealand', accessDate: '2026-12-04' },
  { id: 'state-dept-south-africa', title: 'A Guide to the United States’ History of Recognition, Diplomatic, and Consular Relations: South Africa', publisher: 'United States Department of State, Office of the Historian', url: 'https://history.state.gov/countries/south-africa', accessDate: '2026-12-04' },
  { id: 'nzhistory-treaty', title: 'The Treaty in brief', publisher: 'Manatū Taonga — Ministry for Culture and Heritage', url: 'https://nzhistory.govt.nz/politics/treaty/the-treaty-in-brief', accessDate: '2026-12-04' },
  { id: 'nzhistory-suffrage-milestones', title: 'Women’s suffrage milestones', publisher: 'Manatū Taonga — Ministry for Culture and Heritage', url: 'https://nzhistory.govt.nz/politics/womens-suffrage/suffrage-milestones', accessDate: '2026-12-04' },
  { id: 'un-history', title: 'History of the United Nations', publisher: 'United Nations', url: 'https://www.un.org/en/about-us/history-of-the-un', accessDate: '2026-12-04' },
  { id: 'preply-famous-events', title: '50 famous historical events that changed the world', author: 'Preply Learning Team', publisher: 'Preply', url: 'https://preply.com/en/blog/famous-historical-events/', accessDate: '2026-12-04' },
  { id: 'history-industrial-revolution', title: 'Industrial Revolution', author: 'HISTORY.com Editors', publisher: 'HISTORY', url: 'https://www.history.com/articles/industrial-revolution', accessDate: '2026-12-04' },
  { id: 'wikipedia-irish-famine', title: 'Great Famine (Ireland)', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Great_Famine_(Ireland)', accessDate: '2026-12-04' },
  { id: 'wikipedia-spanish-flu', title: 'Spanish flu', publisher: 'Wikipedia contributors', url: 'https://en.wikipedia.org/wiki/Spanish_flu', accessDate: '2026-12-04' },
  { id: 'awm-first-world-war', title: 'First World War 1914–18', publisher: 'Australian War Memorial', url: 'https://www.awm.gov.au/articles/atwar/first-world-war', accessDate: '2026-12-04' },
  { id: 'nps-civil-war-facts', title: 'Civil War Facts: 1861-1865', publisher: 'National Park Service', url: 'https://www.nps.gov/civilwar/facts.htm', accessDate: '2026-12-04' },
  { id: 'nps-fort-sumter-history', title: 'History & Culture', publisher: 'National Park Service', url: 'https://www.nps.gov/fosu/learn/historyculture/index.htm', accessDate: '2026-12-04' },
  { id: 'nps-fort-sumter-directions', title: 'Directions', publisher: 'National Park Service', url: 'https://www.nps.gov/fosu/planyourvisit/directions.htm', accessDate: '2026-12-04' },
  { id: 'nasa-apollo-11', title: 'Apollo 11 Mission Overview', author: 'Sarah A. Loff', publisher: 'NASA', url: 'https://www.nasa.gov/history/apollo-11-mission-overview/', accessDate: '2026-12-04' }
];

const historicalEventTextFields = [
  'shortTitle', 'startDate', 'endDate', 'country', 'stateProvince', 'region',
  'city', 'scope', 'category', 'description', 'historicalSignificance',
  'createdBy', 'createdDate', 'modifiedDate'
];
const historicalEventListFields = ['impactTypes', 'defaultImpactCommentary', 'tags', 'media'];
const historicalSourceTextFields = ['author', 'publication', 'publisher', 'url', 'archive', 'referenceId', 'isbn', 'citationText', 'accessDate', 'notes', 'type'];

function historicalSourceNormalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Historical source must be an object.');
  if (typeof raw.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.id)) throw new Error('Historical source ID must contain lowercase letters, numbers and hyphens.');
  if (typeof raw.title !== 'string' || !raw.title.trim()) throw new Error('Historical source title is required.');
  const result = { id: raw.id, title: raw.title.trim() };
  for (const field of historicalSourceTextFields) {
    if (raw[field] !== undefined && typeof raw[field] !== 'string') throw new Error(`Historical source ${field} must be text.`);
    result[field] = raw[field] === undefined ? '' : raw[field].trim();
  }
  if (result.url) {
    let url;
    try { url = new URL(result.url); } catch { throw new Error('Historical source URL must be a valid HTTP or HTTPS URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Historical source URL must be a valid HTTP or HTTPS URL without credentials.');
  }
  if (!historicalEventValidDate(result.accessDate)) throw new Error('Historical source access date must be a valid YYYY-MM-DD date or unknown.');
  return result;
}

function historicalCitationNormalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.sourceId !== 'string'
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.sourceId)) throw new Error('Historical citation requires a valid source ID.');
  if (!Array.isArray(raw.fields) || raw.fields.some((field) => typeof field !== 'string' || !field.trim())) throw new Error('Historical citation fields must be a list of text values.');
  if (raw.notes !== undefined && typeof raw.notes !== 'string') throw new Error('Historical citation notes must be text.');
  if (raw.conflicts !== undefined && (!Array.isArray(raw.conflicts) || raw.conflicts.some((conflict) =>
    !conflict || typeof conflict.field !== 'string' || !conflict.field.trim() || typeof conflict.value !== 'string'
    || !conflict.value.trim() || (conflict.notes !== undefined && typeof conflict.notes !== 'string')))) {
    throw new Error('Historical citation conflicts must include a field and a value.');
  }
  return {
    sourceId: raw.sourceId, fields: raw.fields.map((field) => field.trim()), notes: (raw.notes || '').trim(),
    conflicts: (raw.conflicts || []).map((conflict) => ({ field: conflict.field.trim(), value: conflict.value.trim(), notes: (conflict.notes || '').trim() }))
  };
}

function historicalEventValidDate(value, allowPartial = false) {
  if (!value) return true;
  if (allowPartial && /^\d{4}$/.test(value)) return true;
  if (allowPartial && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function historicalEventNormalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Historical event must be an object.');
  if (typeof raw.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.id)) throw new Error('Historical event ID must contain lowercase letters, numbers and hyphens.');
  if (typeof raw.title !== 'string' || !raw.title.trim()) throw new Error('Historical event title is required.');
  const result = { id: raw.id, title: raw.title.trim() };
  if (raw.worldwideSignificant !== undefined && typeof raw.worldwideSignificant !== 'boolean') throw new Error('Worldwide significance must be true or false.');
  result.worldwideSignificant = raw.worldwideSignificant === undefined
    ? Boolean(historicalEventStarters.find((event) => event.id === raw.id)?.worldwideSignificant)
    : raw.worldwideSignificant;
  for (const field of historicalEventTextFields) {
    if (raw[field] !== undefined && typeof raw[field] !== 'string') throw new Error(`Historical event ${field} must be text.`);
    result[field] = raw[field] === undefined ? '' : raw[field].trim();
  }
  for (const field of historicalEventListFields) {
    if (raw[field] !== undefined && (!Array.isArray(raw[field]) || raw[field].some((item) => typeof item !== 'string'))) {
      throw new Error(`Historical event ${field} must be a list of text values.`);
    }
    result[field] = (raw[field] || []).map((item) => item.trim()).filter(Boolean);
  }
  if (raw.primaryImage !== undefined && typeof raw.primaryImage !== 'string') throw new Error('Historical event primary card image must be text.');
  result.primaryImage = (raw.primaryImage || '').trim();
  if (result.primaryImage && (!result.media.includes(result.primaryImage) || !isRenderableImage(result.primaryImage))) {
    throw new Error('The historical event primary card image must be a linked, browser-displayable image.');
  }
  if (raw.citations !== undefined && !Array.isArray(raw.citations)) throw new Error('Historical event citations must be a list.');
  result.citations = (raw.citations || []).map(historicalCitationNormalize);
  if (!historicalEventValidDate(result.startDate, true) || !historicalEventValidDate(result.endDate, true)) throw new Error('Historical event dates must be valid YYYY, YYYY-MM or YYYY-MM-DD dates or unknown.');
  const startBound = result.startDate.length === 4 ? `${result.startDate}-01-01`
    : result.startDate.length === 7 ? `${result.startDate}-01` : result.startDate;
  const endBound = result.endDate.length === 4 ? `${result.endDate}-12-31`
    : result.endDate.length === 7 ? `${result.endDate}-31` : result.endDate;
  if (result.startDate && result.endDate && endBound < startBound) throw new Error('Historical event end date precedes its start date.');
  return result;
}

function historicalEventsRead() {
  const saved = readSelection(historicalEventsStorageKey);
  if (saved === null) return { version: 1, overrides: {}, deletedIds: [], sources: {}, deletedSourceIds: [] };
  if (!saved || typeof saved !== 'object' || saved.version !== 1 || !saved.overrides || typeof saved.overrides !== 'object'
      || Array.isArray(saved.overrides) || !Array.isArray(saved.deletedIds) || saved.deletedIds.some((id) => typeof id !== 'string')) {
    throw new Error('Historical event repository is invalid; its contents were not changed.');
  }
  const overrides = {};
  for (const [id, value] of Object.entries(saved.overrides)) {
    const record = historicalEventNormalize(value);
    if (record.id !== id) throw new Error('Historical event repository contains a mismatched ID.');
    overrides[id] = record;
  }
  if (saved.sources !== undefined && (!saved.sources || typeof saved.sources !== 'object' || Array.isArray(saved.sources))) throw new Error('Historical source repository is invalid; its contents were not changed.');
  if (saved.deletedSourceIds !== undefined && (!Array.isArray(saved.deletedSourceIds) || saved.deletedSourceIds.some((id) => typeof id !== 'string'))) throw new Error('Historical source repository is invalid; its contents were not changed.');
  const sources = {};
  for (const [id, value] of Object.entries(saved.sources || {})) {
    const record = historicalSourceNormalize(value);
    if (record.id !== id) throw new Error('Historical source repository contains a mismatched ID.');
    sources[id] = record;
  }
  return { version: 1, overrides, deletedIds: [...saved.deletedIds], sources, deletedSourceIds: [...(saved.deletedSourceIds || [])] };
}

function historicalSourcesList() {
  const saved = historicalEventsRead();
  const records = new Map(historicalSourceStarters.map((item) => [item.id, historicalSourceNormalize(item)]));
  for (const id of saved.deletedSourceIds) records.delete(id);
  for (const [id, source] of Object.entries(saved.sources)) records.set(id, source);
  return [...records.values()];
}

function historicalSourceSave(raw) {
  const source = historicalSourceNormalize(raw);
  const saved = historicalEventsRead();
  saved.sources[source.id] = source;
  saved.deletedSourceIds = saved.deletedSourceIds.filter((id) => id !== source.id);
  if (!storeSelection(historicalEventsStorageKey, saved)) throw new Error('Historical source could not be saved.');
  return source;
}

function historicalSourceDelete(id) {
  const saved = historicalEventsRead();
  if (!historicalSourcesList().some((source) => source.id === id)) throw new Error('Historical source was not found.');
  if (historicalEventsList().some((event) => event.citations.some((citation) => citation.sourceId === id))) throw new Error('Historical source is still cited by an event.');
  delete saved.sources[id];
  if (!saved.deletedSourceIds.includes(id)) saved.deletedSourceIds.push(id);
  if (!storeSelection(historicalEventsStorageKey, saved)) throw new Error('Historical source could not be deleted.');
}

function historicalEventsList() {
  const saved = historicalEventsRead();
  const records = new Map(historicalEventStarters.map((item) => [item.id, historicalEventNormalize(item)]));
  for (const id of saved.deletedIds) records.delete(id);
  for (const [id, event] of Object.entries(saved.overrides)) records.set(id, event);
  return [...records.values()];
}

function historicalEventSave(raw) {
  const event = historicalEventNormalize(raw);
  const saved = historicalEventsRead();
  const sourceIds = new Set(historicalSourcesList().map((source) => source.id));
  if (event.citations.some((citation) => !sourceIds.has(citation.sourceId))) throw new Error('Historical citation refers to an unknown source.');
  saved.overrides[event.id] = event;
  saved.deletedIds = saved.deletedIds.filter((id) => id !== event.id);
  if (!storeSelection(historicalEventsStorageKey, saved)) throw new Error('Historical event could not be saved.');
  historicalResearchChanged();
  return event;
}

function historicalEventDelete(id) {
  const saved = historicalEventsRead();
  if (!historicalEventsList().some((event) => event.id === id)) throw new Error('Historical event was not found.');
  if (typeof historicalEventIsLinked === 'function' && historicalEventIsLinked(id)) throw new Error('This event is linked to a person. Remove its links before deleting it.');
  delete saved.overrides[id];
  if (!saved.deletedIds.includes(id)) saved.deletedIds.push(id);
  if (!storeSelection(historicalEventsStorageKey, saved)) throw new Error('Historical event could not be deleted.');
  historicalResearchChanged();
}

function historicalEventsExport() {
  return { version: 1, events: historicalEventsList(), sources: historicalSourcesList() };
}

function historicalEventsImport(data) {
  if (!data || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.events) || !Array.isArray(data.sources)) {
    throw new Error('Expected a historical events export with version 1, events and sources.');
  }
  const saved = historicalEventsRead();
  const events = new Map(historicalEventsList().map((item) => [item.id, item]));
  const sources = new Map(historicalSourcesList().map((item) => [item.id, item]));
  const incomingSources = new Set();
  const incomingEvents = new Set();
  let added = 0;
  for (const raw of data.sources) {
    const source = historicalSourceNormalize(raw);
    if (incomingSources.has(source.id)) throw new Error(`Duplicate source ID in import: ${source.id}.`);
    incomingSources.add(source.id);
    const existing = sources.get(source.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(source)) throw new Error(`Source ID already exists with different content: ${source.id}.`);
    if (!existing) {
      saved.sources[source.id] = source;
      saved.deletedSourceIds = saved.deletedSourceIds.filter((id) => id !== source.id);
      sources.set(source.id, source);
    }
  }
  for (const raw of data.events) {
    const event = historicalEventNormalize(raw);
    if (incomingEvents.has(event.id)) throw new Error(`Duplicate event ID in import: ${event.id}.`);
    incomingEvents.add(event.id);
    const existing = events.get(event.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(event)) throw new Error(`Event ID already exists with different content: ${event.id}.`);
    if (!existing) {
      if (event.citations.some((citation) => !sources.has(citation.sourceId))) throw new Error(`Event ${event.id} cites an unavailable source.`);
      saved.overrides[event.id] = event;
      saved.deletedIds = saved.deletedIds.filter((id) => id !== event.id);
      added += 1;
    }
  }
  if (!storeSelection(historicalEventsStorageKey, saved)) throw new Error('Historical events could not be imported.');
  historicalResearchChanged();
  return added;
}

const historicalLinksStorageKey = 'kinship-atlas:historical-links:v1';
const historicalLinkStatuses = ['suggested', 'approved', 'rejected', 'hidden'];
const historicalLifePeriods = [
  ['birth', 'Birth'], ['childhood', 'Childhood'], ['education', 'Education'], ['occupation', 'Occupation'],
  ['military', 'Military service'], ['marriage', 'Marriage'], ['migration', 'Migration'],
  ['residence', 'Residence'], ['retirement', 'Retirement'], ['death', 'Death']
];
let historicalLinksCache = null;
let historicalEventsMapCache = null;

function historicalResearchChanged(personId = '') {
  if (typeof timelineInvalidate === 'function') timelineInvalidate();
  if (!personId) historicalEventsMapCache = null;
  if (typeof researchIntelligenceHistoricalChanged === 'function') researchIntelligenceHistoricalChanged(personId);
  if (typeof researchInvalidate === 'function') researchInvalidate();
  if (state.timelineMode && typeof renderTimelineView === 'function') renderTimelineView();
}

function historicalLinksRead() {
  if (historicalLinksCache) return historicalLinksCache;
  const saved = readSelection(historicalLinksStorageKey);
  if (saved === null) return (historicalLinksCache = { version: 1, trees: {} });
  if (!saved || saved.version !== 1 || !saved.trees || typeof saved.trees !== 'object' || Array.isArray(saved.trees)) {
    throw new Error('Historical links are invalid; their contents were not changed.');
  }
  if (saved.updatedAt !== undefined && (!Number.isSafeInteger(saved.updatedAt) || saved.updatedAt < 0)) {
    throw new Error('Historical link timestamp is invalid; its contents were not changed.');
  }
  for (const people of Object.values(saved.trees)) {
    if (!people || typeof people !== 'object' || Array.isArray(people)) throw new Error('Historical links are invalid; their contents were not changed.');
    for (const [personId, links] of Object.entries(people)) {
      if (!Array.isArray(links)) throw new Error('Historical links are invalid; their contents were not changed.');
      const eventIds = new Set();
      const linkIds = new Set();
      for (const link of links) {
        historicalLinkValidate(link);
        if (link.personId !== personId || eventIds.has(link.eventId) || linkIds.has(link.id)) throw new Error('Historical links contain duplicate or mismatched records.');
        eventIds.add(link.eventId);
        linkIds.add(link.id);
      }
    }
  }
  historicalLinksCache = saved;
  return saved;
}

function historicalLinkValidate(link) {
  if (!link || typeof link !== 'object' || Array.isArray(link)
      || typeof link.id !== 'string' || !link.id
      || typeof link.personId !== 'string' || !link.personId
      || typeof link.eventId !== 'string' || !link.eventId
      || !historicalLinkStatuses.includes(link.status)
      || typeof link.commentary !== 'string' || typeof link.researchNotes !== 'string'
      || !Array.isArray(link.journalIds) || link.journalIds.some((id) => typeof id !== 'string' || !id)
      || !Array.isArray(link.hypothesisIds) || link.hypothesisIds.some((id) => typeof id !== 'string' || !id)
      || (link.periods !== undefined && (!Array.isArray(link.periods) || link.periods.some((period) => !historicalLifePeriods.some(([id]) => id === period))))
      || (link.hypothesisRelations !== undefined && (!link.hypothesisRelations || typeof link.hypothesisRelations !== 'object'
        || Array.isArray(link.hypothesisRelations) || Object.entries(link.hypothesisRelations).some(([id, value]) =>
          !link.hypothesisIds.includes(id) || !['related', 'supporting', 'contradicting'].includes(value))))) {
    throw new Error('Historical link is invalid; its contents were not changed.');
  }
}

function historicalLinksFor(personId) {
  const trees = historicalLinksRead().trees;
  const people = Object.prototype.hasOwnProperty.call(trees, researchJournalTreeKey()) ? trees[researchJournalTreeKey()] : {};
  return Object.prototype.hasOwnProperty.call(people, personId) ? people[personId].map((link) => ({
    ...link, journalIds: [...link.journalIds], hypothesisIds: [...link.hypothesisIds],
    periods: [...(link.periods || [])], hypothesisRelations: { ...(link.hypothesisRelations || {}) }
  })) : [];
}

function historicalLinksPersist(saved, trees) {
  const updated = { version: 1, updatedAt: Math.max(Date.now(), (saved.updatedAt || 0) + 1), trees };
  if (typeof helperSelections !== 'undefined' && helperSelections) {
    const body = JSON.stringify({ app: 'Kinship Atlas', version: 1, selections: { ...helperSelections, [historicalLinksStorageKey]: updated } });
    if (new Blob([body]).size > 5 * 1024 * 1024) throw new Error('Historical links exceed the helper selections size limit; no changes were saved.');
  }
  if (!storeSelection(historicalLinksStorageKey, updated)) throw new Error('Historical links could not be saved.');
  historicalLinksCache = updated;
}

function historicalLinkSave(raw) {
  historicalLinkValidate(raw);
  if (!state.people.has(raw.personId)) throw new Error('The person is not in the current tree.');
  if (!historicalEventsList().some((event) => event.id === raw.eventId)) throw new Error('Historical event was not found.');
  const links = historicalLinksFor(raw.personId);
  const index = links.findIndex((link) => link.id === raw.id);
  if (links.some((link) => link.eventId === raw.eventId && link.id !== raw.id)) throw new Error('This person already has a link to that event.');
  if (index < 0 && raw.status !== 'suggested') throw new Error('A new link must begin as suggested and be approved separately.');
  if (index >= 0 && links[index].eventId !== raw.eventId) throw new Error('An existing link cannot be moved to another event.');
  const next = { ...raw, journalIds: [...new Set(raw.journalIds)], hypothesisIds: [...new Set(raw.hypothesisIds)],
    periods: [...new Set(raw.periods || [])], hypothesisRelations: { ...(raw.hypothesisRelations || {}) } };
  if (index < 0) links.push(next);
  else links[index] = next;
  const saved = historicalLinksRead();
  const tree = researchJournalTreeKey();
  const people = Object.prototype.hasOwnProperty.call(saved.trees, tree) ? saved.trees[tree] : {};
  historicalLinksPersist(saved, { ...saved.trees, [tree]: { ...people, [raw.personId]: links } });
  historicalResearchChanged(raw.personId);
  return next;
}

function historicalLinkDelete(personId, id) {
  const links = historicalLinksFor(personId);
  const remaining = links.filter((link) => link.id !== id);
  if (remaining.length === links.length) throw new Error('Historical link was not found.');
  const saved = historicalLinksRead();
  const tree = researchJournalTreeKey();
  const people = { ...saved.trees[tree] };
  if (remaining.length) people[personId] = remaining;
  else delete people[personId];
  historicalLinksPersist(saved, { ...saved.trees, [tree]: people });
  historicalResearchChanged(personId);
}

function historicalEventIsLinked(eventId) {
  return Object.values(historicalLinksRead().trees).some((people) =>
    Object.values(people).some((links) => links.some((link) => link.eventId === eventId)));
}

function historicalApprovedContext(personId) {
  const links = historicalLinksFor(personId).filter((link) => link.status === 'approved');
  if (!links.length) return [];
  const events = historicalEventsMapCache || (historicalEventsMapCache = new Map(historicalEventsList().map((event) => [event.id, event])));
  return links.map((link) => {
    const event = events.get(link.eventId);
    if (!event) throw new Error(`Approved historical event ${link.eventId} is unavailable.`);
    return { link, event };
  });
}

function historicalRelevantTimeline(person, events = historicalEventsList(), sources = historicalSourcesList(), links = historicalLinksFor(person.id)) {
  const personEvents = person.events || [];
  const births = personEvents.filter((event) => event.type === 'BIRT' && event.date).map((event) => analyticsDateRange(event.date));
  if (!births.length || births.some((range) => !range || !Number.isFinite(range.from))) return [];
  const birthBound = Math.min(...births.map((range) => range.from));
  const deaths = personEvents.filter((event) => event.type === 'DEAT' && event.date).map((event) => analyticsDateRange(event.date));
  if (deaths.some((range) => !range || !Number.isFinite(range.to))) return [];
  const deathBound = deaths.length ? Math.max(...deaths.map((range) => range.to)) : Date.now();
  if (birthBound > deathBound) return [];
  const countryOf = (place) => (countryFlagForPlace(place)?.country
    || String(place || '').split(',').map((part) => part.trim()).filter(Boolean).pop() || '').toLocaleLowerCase();
  const birthCountries = new Set();
  for (const event of personEvents.filter((item) => item.type === 'BIRT')) {
    const country = countryOf(event.place);
    if (country) birthCountries.add(country);
  }
  const deathCountries = new Set(personEvents.filter((event) => event.type === 'DEAT')
    .map((event) => countryOf(event.place)).filter(Boolean));
  const movements = new Map();
  for (const event of personEvents) {
    const detail = event.type === 'EVEN' ? String(event.detail || '').trim().toLocaleLowerCase() : '';
    const arrival = event.type === 'IMMI' || ['arrival', 'immigration'].includes(detail);
    const departure = event.type === 'EMIG' || ['departure', 'emigration'].includes(detail);
    const travel = detail === 'travel';
    const country = countryOf(event.place);
    if (!country || !(arrival || departure || (travel && deathCountries.has(country)))) continue;
    const range = analyticsDateRange(event.date);
    if (!range) continue;
    if (!movements.has(country)) movements.set(country, []);
    movements.get(country).push({ kind: departure ? 'departure' : 'arrival', range });
  }
  const countries = new Map();
  for (const country of new Set([...birthCountries, ...deathCountries, ...movements.keys()])) {
    if (birthCountries.has(country)) {
      countries.set(country, [{ from: birthBound, to: deathBound, reason: 'matches birthplace country label' }]);
      continue;
    }
    const journeys = (movements.get(country) || []).sort((a, b) =>
      a.range.from - b.range.from || (a.kind === b.kind ? a.range.to - b.range.to : a.kind === 'arrival' ? -1 : 1));
    const arrivals = journeys.filter((item) => item.kind === 'arrival');
    if (deathCountries.has(country) && !arrivals.length) {
      countries.set(country, [{ from: birthBound, to: deathBound, reason: 'matches death-place country label; arrival date unknown' }]);
      continue;
    }
    const firstArrival = deathCountries.has(country) ? Math.min(...arrivals.map((item) => item.range.from)) : birthBound;
    const periods = [];
    let start = null;
    let lastDeparture = birthBound;
    const reason = deathCountries.has(country)
      ? 'matches death-place country label and possible period after arrival or travel'
      : 'matches migration country label and possible arrival/departure period';
    function addPeriod(from, to) {
      from = Math.max(from, birthBound, firstArrival);
      to = Math.min(to, deathBound);
      if (from <= to) periods.push({ from, to, reason });
    }
    for (const journey of journeys) {
      if (journey.kind === 'arrival') {
        if (start === null) start = journey.range.from;
        else start = Math.min(start, journey.range.from);
      } else {
        addPeriod(start === null ? lastDeparture : start, journey.range.to);
        start = null;
        lastDeparture = Math.max(lastDeparture, journey.range.to);
      }
    }
    if (start !== null) addPeriod(start, deathBound);
    if (periods.length) countries.set(country, periods);
  }
  const knownSources = new Set(sources.map((source) => source.id));
  const linkMap = new Map(links.map((link) => [link.eventId, link]));
  const rows = [];
  for (const event of events) {
    const link = linkMap.get(event.id);
    if (link && ['hidden', 'rejected'].includes(link.status)) continue;
    const citations = event.citations.filter((citation) => knownSources.has(citation.sourceId));
    const countryLabels = [...new Set(String(event.country || '').split(',')
      .map((country) => country.trim()).filter(Boolean).map(countryOf))];
    const countryChecked = citations.some((citation) => citation.fields.includes('country'))
      && !citations.some((citation) => citation.conflicts.some((conflict) => conflict.field === 'country'));
    // Country labels are matching targets, not verification of historical geography.
    const periods = countryLabels.flatMap((country) => countries.get(country) || []);
    if (!event.worldwideSignificant && !periods.length) continue;
    for (const [field, boundary] of [['startDate', 'start'], ['endDate', 'end']]) {
      const date = event[field];
      if (!date || (field === 'endDate' && date === event.startDate)) continue;
      const evidence = citations.filter((citation) => citation.fields.includes(field));
      if (!evidence.length || citations.some((citation) => citation.conflicts.some((conflict) => conflict.field === field))) continue;
      const [year, month, day] = date.split('-').map(Number);
      if (year < 1000) continue;
      const from = Date.UTC(year, (month || 1) - 1, day || 1);
      const to = day ? from : month ? Date.UTC(year, month, 0) : Date.UTC(year, 11, 31);
      if (from > deathBound || to < birthBound) continue;
      const period = periods?.find((item) => from <= item.to && to >= item.from);
      const reason = event.worldwideSignificant ? 'significant worldwide' : period
        ? `${period.reason}${!countryChecked || countryLabels.length > 1 ? '; researcher-defined country matching labels, not source verification' : ''}` : '';
      if (!reason) continue;
      rows.push({ event, date, boundary: event.startDate === event.endDate ? 'date' : boundary, reason,
        status: link?.status === 'approved' ? 'approved' : 'suggested',
        sourceIds: [...new Set([...evidence, ...(!event.worldwideSignificant && countryChecked && countryLabels.length === 1
          ? citations.filter((citation) => citation.fields.includes('country')) : [])].map((citation) => citation.sourceId))] });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.event.title.localeCompare(b.event.title));
}

function historicalContextPanel(person) {
  const panel = document.createElement('section');
  panel.className = 'historical-context-panel';
  const heading = document.createElement('h3');
  heading.textContent = 'Historical Context';
  const notice = document.createElement('p');
  notice.textContent = 'Historical context is a research aid, not a personal fact. Review suggestions before approving them.';
  panel.append(heading, notice);
  try {
    const links = historicalLinksFor(person.id);
    const events = historicalEventsList();
    const eventMap = new Map(events.map((event) => [event.id, event]));
    const sourceMap = new Map(historicalSourcesList().map((source) => [source.id, source]));
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Historical event to suggest');
    select.append(new Option('Choose an event', ''));
    const linked = new Set(links.map((link) => link.eventId));
    for (const event of events) if (!linked.has(event.id)) select.append(new Option(`${event.title} (${event.startDate || 'unknown date'})`, event.id));
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'button button-secondary';
    add.textContent = 'Suggest event';
    add.addEventListener('click', () => {
      try {
        if (!select.value) throw new Error('Choose a historical event first.');
        historicalLinkSave({
          id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, personId: person.id,
          eventId: select.value, status: 'suggested', commentary: '', researchNotes: '', journalIds: [], hypothesisIds: []
        });
        renderDetails();
        showToast('Historical event added as a suggestion.');
      } catch (error) {
        console.error('Historical suggestion could not be saved.', error);
        showToast(error.message || 'Historical suggestion could not be saved.');
      }
    });
    const chooser = document.createElement('div');
    chooser.className = 'historical-context-actions';
    chooser.append(select, add);
    panel.append(chooser);
    for (const status of historicalLinkStatuses) {
      const group = links.filter((link) => link.status === status);
      if (!group.length) continue;
      const title = document.createElement('h4');
      title.textContent = `${status[0].toUpperCase()}${status.slice(1)} historical events`;
      panel.append(title);
      for (const link of group) panel.append(historicalContextLinkCard(link, eventMap.get(link.eventId), sourceMap));
    }
    panel.append(historicalContextTimeline(person, links, eventMap));
  } catch (error) {
    console.error('Historical context could not be read.', error);
    const message = document.createElement('p');
    message.className = 'form-error';
    message.textContent = error.message || 'Historical context could not be read.';
    panel.append(message);
  }
  return panel;
}

function historicalContextLinkCard(link, event, sources) {
  const card = document.createElement('article');
  card.className = 'historical-context-card';
  const title = document.createElement('strong');
  title.textContent = event ? `${event.title} — ${event.startDate || 'unknown date'}` : `Unavailable event: ${link.eventId}`;
  card.append(title);
  if (event) {
    const evidence = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Sources and citations';
    evidence.append(summary);
    if (!event.citations.length) evidence.append(document.createTextNode('No citations recorded.'));
    for (const citation of event.citations) {
      const source = sources.get(citation.sourceId);
      const item = document.createElement('p');
      item.textContent = `${source?.title || `Unavailable source: ${citation.sourceId}`} (${citation.sourceId}; checked: ${citation.fields.join(', ') || 'not specified'}). ${citation.notes}`;
      for (const conflict of citation.conflicts) item.append(document.createTextNode(` Conflicting evidence — ${conflict.field}: ${conflict.value}. ${conflict.notes}`));
      evidence.append(item);
    }
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'button button-secondary';
    open.textContent = 'Open historical event';
    open.addEventListener('click', () => {
      historicalExpandedEvent = event.id;
      administrationSection = 'historical-events';
      setAdministrationMode(true);
    });
    card.append(evidence, open);
  }
  const form = document.createElement('form');
  form.className = 'administration-rule-form';
  historicalFormField(form, 'Commentary (research interpretation)', 'commentary', link.commentary, true);
  historicalFormField(form, 'Research notes', 'researchNotes', link.researchNotes, true);
  const periods = document.createElement('fieldset');
  const periodLegend = document.createElement('legend');
  periodLegend.textContent = 'Biography life periods (researcher selected)';
  periods.append(periodLegend);
  for (const [id, label] of historicalLifePeriods) {
    const wrapper = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'periods';
    input.value = id;
    input.checked = link.periods.includes(id);
    wrapper.append(input, document.createTextNode(` ${label}`));
    periods.append(wrapper);
  }
  form.append(periods);
  const journal = typeof journalEntries === 'function' ? journalEntries(link.personId) : [];
  const hypotheses = typeof hypothesesFor === 'function' ? hypothesesFor(link.personId) : [];
  for (const [label, name, entries, selected] of [
    ['Journal entries', 'journalIds', journal, link.journalIds],
    ['Hypotheses', 'hypothesisIds', hypotheses, link.hypothesisIds]
  ]) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = `Link ${label.toLowerCase()}`;
    fieldset.append(legend);
    const known = new Set(entries.map((entry) => entry.id));
    const options = [...entries, ...selected.filter((id) => !known.has(id)).map((id) => ({ id, title: `Unavailable record: ${id}` }))];
    if (!options.length) fieldset.append(document.createTextNode(`No ${label.toLowerCase()} available.`));
    for (const entry of options) {
      const wrapper = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.name = name;
      checkbox.value = entry.id;
      checkbox.checked = selected.includes(entry.id);
      wrapper.append(checkbox, document.createTextNode(` ${entry.title || entry.id}`));
      if (name === 'hypothesisIds') {
        const relation = document.createElement('select');
        relation.name = `hypothesisRelation:${entry.id}`;
        relation.setAttribute('aria-label', `Historical relationship to ${entry.title || entry.id}`);
        relation.append(new Option('Related context', 'related'), new Option('Supporting context', 'supporting'), new Option('Contradicting context', 'contradicting'));
        relation.value = link.hypothesisRelations[entry.id] || 'related';
        wrapper.append(relation);
      }
      fieldset.append(wrapper);
    }
    form.append(fieldset);
  }
  const actions = document.createElement('div');
  actions.className = 'historical-context-actions';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'button button-secondary';
  save.textContent = 'Save commentary';
  actions.append(save);
  for (const status of historicalLinkStatuses) {
    if (status === link.status) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-secondary';
    button.textContent = { suggested: 'Mark suggested', approved: 'Approve', rejected: 'Reject', hidden: 'Hide' }[status];
    button.addEventListener('click', () => saveLink(status));
    actions.append(button);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button button-secondary';
  remove.textContent = 'Remove link';
  remove.addEventListener('click', () => {
    if (!window.confirm('Remove this historical context link? The historical event will be kept.')) return;
    try { historicalLinkDelete(link.personId, link.id); renderDetails(); showToast('Historical link removed.'); }
    catch (error) { console.error('Historical link could not be removed.', error); showToast(error.message || 'Historical link could not be removed.'); }
  });
  actions.append(remove);
  form.append(actions);
  function saveLink(status) {
    try {
      const latest = historicalLinksFor(link.personId).find((item) => item.id === link.id);
      if (JSON.stringify(latest) !== JSON.stringify(link)) throw new Error('The link changed since this form opened. Reload it before saving.');
      const data = new FormData(form);
      const hypothesisIds = data.getAll('hypothesisIds');
      historicalLinkSave({ ...link, status, commentary: String(data.get('commentary')), researchNotes: String(data.get('researchNotes')),
        journalIds: data.getAll('journalIds'), hypothesisIds, periods: data.getAll('periods'),
        hypothesisRelations: Object.fromEntries(hypothesisIds.map((id) => [id, data.get(`hypothesisRelation:${id}`)])) });
      renderDetails();
      showToast('Historical context updated.');
    } catch (error) {
      console.error('Historical context could not be saved.', error);
      showToast(error.message || 'Historical context could not be saved.');
    }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); saveLink(link.status); });
  card.append(form);
  return card;
}

function historicalContextTimeline(person, links, eventMap) {
  const wrapper = document.createElement('section');
  const heading = document.createElement('h4');
  heading.textContent = 'Timeline';
  const filter = document.createElement('select');
  filter.setAttribute('aria-label', 'Timeline events');
  filter.append(new Option('Show both', 'both'), new Option('Show personal events', 'personal'),
    new Option('Show historical events', 'historical'), new Option('Show approved context only', 'approved'),
    new Option('Show personal and suggested or approved context', 'review'));
  const list = document.createElement('ol');
  function paint() {
    const rows = [];
    if (filter.value !== 'historical' && filter.value !== 'approved') {
      for (const event of [...person.events, ...marriageEventsFor(person)]) {
        const year = Number(yearFrom(event.date));
        if (year) rows.push({ year, text: `${event.date} — ${event.title || event.detail || event.type}`, type: 'personal' });
      }
    }
    if (filter.value !== 'personal') {
      for (const link of links.filter((item) => item.status === 'approved' || (filter.value === 'review' && item.status === 'suggested'))) {
        const event = eventMap.get(link.eventId);
        if (event?.startDate) rows.push({ year: Number(event.startDate.slice(0, 4)), text: `${event.startDate} — ${event.title} [${link.status}]`, type: 'historical' });
      }
    }
    rows.sort((a, b) => a.year - b.year);
    list.replaceChildren();
    for (const row of rows) {
      const item = document.createElement('li');
      item.className = `historical-timeline-${row.type}`;
      item.textContent = `${row.type === 'historical' ? 'Historical context: ' : 'Personal event: '}${row.text}`;
      list.append(item);
    }
    if (!rows.length) {
      const item = document.createElement('li');
      item.textContent = 'No dated events to show.';
      list.append(item);
    }
  }
  filter.addEventListener('change', paint);
  wrapper.append(heading, filter, list);
  paint();
  return wrapper;
}

function historicalResearchLinksNode(personId, kind, recordId) {
  try {
    const field = kind === 'journal' ? 'journalIds' : 'hypothesisIds';
    const links = historicalLinksFor(personId).filter((link) => link.status !== 'hidden' && link[field].includes(recordId));
    if (!links.length) return null;
    const events = new Map(historicalEventsList().map((event) => [event.id, event]));
    const container = document.createElement('div');
    container.className = 'journal-entry-notes';
    for (const link of links) {
      const row = document.createElement('p');
      const relation = kind === 'hypothesis' ? {
        supporting: 'Supporting context', contradicting: 'Contradicting context', related: 'Related context'
      }[link.hypothesisRelations[recordId] || 'related'] : 'Historical context';
      row.textContent = `${relation} (not a personal fact): ${events.get(link.eventId)?.title || `Unavailable event: ${link.eventId}`} [${link.status}]${link.commentary ? ` — ${link.commentary}` : ''}`;
      container.append(row);
    }
    return container;
  } catch (error) {
    console.error('Linked historical context could not be read.', error);
    const message = document.createElement('p');
    message.className = 'form-error';
    message.textContent = 'Linked historical context could not be read.';
    return message;
  }
}

function historicalEventAnalysis(events, peopleLinks, people) {
  const countries = new Map();
  const categories = new Map();
  const references = new Map();
  const approvedReferences = new Map();
  const linkedCountries = new Map();
  const linkedThemes = new Map();
  const eventMap = new Map(events.map((event) => [event.id, event]));
  for (const event of events) {
    const country = event.country || 'Unknown';
    const category = event.category || 'Unknown';
    countries.set(country, (countries.get(country) || 0) + 1);
    categories.set(category, (categories.get(category) || 0) + 1);
  }
  let linkedPeople = 0;
  let approvedPeople = 0;
  let unavailableLinks = 0;
  for (const [personId, links] of Object.entries(peopleLinks)) {
    if (!people.has(personId)) { unavailableLinks += links.length; continue; }
    if (links.length) linkedPeople++;
    if (links.some((link) => link.status === 'approved' && eventMap.has(link.eventId))) approvedPeople++;
    const countriesForPerson = new Set();
    const themesForPerson = new Set();
    const approvedForPerson = new Set();
    for (const link of links) {
      const event = eventMap.get(link.eventId);
      if (!event) { unavailableLinks++; continue; }
      references.set(link.eventId, (references.get(link.eventId) || 0) + 1);
      if (link.status !== 'approved') continue;
      approvedForPerson.add(link.eventId);
      if (event.country) countriesForPerson.add(event.country);
      for (const theme of [...(event.impactTypes || []), ...(event.tags || [])]) themesForPerson.add(theme);
    }
    for (const id of approvedForPerson) approvedReferences.set(id, (approvedReferences.get(id) || 0) + 1);
    for (const country of countriesForPerson) linkedCountries.set(country, (linkedCountries.get(country) || 0) + 1);
    for (const theme of themesForPerson) linkedThemes.set(theme, (linkedThemes.get(theme) || 0) + 1);
  }
  const counts = (map) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    totalEvents: events.length, linkedPeople, approvedPeople, totalPeople: people.size, unavailableLinks,
    countries: counts(countries), categories: counts(categories),
    references: counts(references).map(([id, count]) => [eventMap.get(id).title, count]),
    approvedReferences: counts(approvedReferences).map(([id, count]) => [eventMap.get(id).title, count]),
    approvedEvents: counts(approvedReferences).map(([id, count]) => ({ event: eventMap.get(id), count })),
    linkedCountries: counts(linkedCountries), linkedThemes: counts(linkedThemes)
  };
}

function historicalSharedFamilyContext(families, peopleLinks, people, events, limit = 50) {
  const eventMap = new Map(events.map((event) => [event.id, event]));
  const results = [];
  for (const [familyId, family] of families) {
    const participants = new Set([family.husbandId, family.wifeId, ...(family.childIds || [])].filter((id) => id && people.has(id)));
    const byEvent = new Map();
    for (const personId of participants) {
      for (const link of Object.prototype.hasOwnProperty.call(peopleLinks, personId) ? peopleLinks[personId] : []) {
        if (link.status !== 'approved' || !eventMap.has(link.eventId)) continue;
        if (!byEvent.has(link.eventId)) byEvent.set(link.eventId, new Map());
        byEvent.get(link.eventId).set(personId, link.commentary);
      }
    }
    for (const [eventId, linkedPeople] of byEvent) {
      if (linkedPeople.size < 2) continue;
      if (results.length >= limit) return { results, truncated: true };
      results.push({ familyId, event: eventMap.get(eventId), count: linkedPeople.size,
        commentary: [...linkedPeople.values()].filter(Boolean) });
    }
  }
  return { results, truncated: false };
}

function openHistoricalEventAnalysis() {
  try {
    const tree = researchJournalTreeKey();
    const trees = historicalLinksRead().trees;
    const peopleLinks = Object.prototype.hasOwnProperty.call(trees, tree) ? trees[tree] : {};
    const result = historicalEventAnalysis(historicalEventsList(), peopleLinks, state.people);
    const dialog = document.querySelector('#historicalEventAnalysisDialog');
    const percent = result.totalPeople ? (100 * result.approvedPeople / result.totalPeople).toFixed(1) : '0.0';
    dialog.querySelector('#historicalEventAnalysisSummary').textContent =
      `${result.totalEvents.toLocaleString()} historical events; ${result.linkedPeople.toLocaleString()} ${result.linkedPeople === 1 ? 'person' : 'people'} linked; `
      + `${result.approvedPeople.toLocaleString()} of ${result.totalPeople.toLocaleString()} people have approved context (${percent}%). `
      + `${result.unavailableLinks.toLocaleString()} links refer to unavailable people or events.`;
    const body = dialog.querySelector('#historicalEventAnalysisBody');
    body.replaceChildren();
    for (const [title, rows] of [['Events by country', result.countries], ['Events by category', result.categories],
      ['Most referenced events (all link statuses)', result.references],
      ['Events linked to people (approved context)', result.approvedReferences],
      ['Event country labels linked to people (approved context; not nationality)', result.linkedCountries],
      ['Event tags and impact types linked to people (approved context; not demonstrated impact)', result.linkedThemes]]) {
      const heading = document.createElement('h3');
      heading.textContent = title;
      body.append(heading, lifeEventTypeTable(['Name', 'Count'], rows));
    }
    showModalFocused(dialog);
  } catch (error) {
    console.error('Historical event analysis failed.', error);
    showToast(error.message || 'Historical event analysis failed.');
  }
}

let historicalExpandedEvent = '';
let historicalEventBeingEdited = null;

function historicalRefreshEvidence(updatedEvent = null) {
  const editor = document.querySelector('.historical-event-details .historical-event-editor');
  if (editor && updatedEvent && historicalEventBeingEdited?.id === updatedEvent.id) {
    historicalEventBeingEdited.citations = updatedEvent.citations;
  }
  renderAdministration();
  if (editor) {
    const replacement = document.querySelector('.historical-event-details .historical-event-editor');
    if (replacement) replacement.replaceWith(editor);
  }
}

function historicalFormField(form, label, name, value = '', multiline = false) {
  const wrapper = document.createElement('label');
  wrapper.className = 'administration-field';
  wrapper.append(document.createTextNode(label));
  const input = document.createElement(multiline ? 'textarea' : 'input');
  input.name = name;
  input.value = value;
  wrapper.append(input);
  form.append(wrapper);
  return input;
}

function historicalFormError(form, error) {
  console.error('Historical evidence could not be saved.', error);
  form.querySelector('[role="alert"]').textContent = error.message || 'The change could not be saved.';
}

function historicalEventEditor(record) {
  const form = document.createElement('form');
  form.className = 'administration-rule-form historical-event-editor';
  const heading = document.createElement('h3');
  heading.textContent = record ? `Edit event: ${record.title}` : 'Add a historical event';
  form.append(heading);
  const id = historicalFormField(form, 'Event ID (lowercase letters, numbers and hyphens)', 'id', record?.id || '');
  id.required = true;
  id.readOnly = Boolean(record);
  const title = historicalFormField(form, 'Title', 'title', record?.title || '');
  title.required = true;
  for (const [name, label, multiline] of [
    ['description', 'Description', true], ['startDate', 'Start date (YYYY, YYYY-MM or YYYY-MM-DD)'],
    ['endDate', 'End date (YYYY, YYYY-MM or YYYY-MM-DD)'], ['country', 'Country'],
    ['stateProvince', 'State / province'], ['region', 'Region'], ['city', 'City'],
    ['category', 'Category'], ['historicalSignificance', 'Historical significance', true]
  ]) historicalFormField(form, label, name, record?.[name] || '', multiline);
  const countryNotice = document.createElement('p');
  countryNotice.className = 'historical-editor-notice';
  countryNotice.textContent = 'Country may contain multiple comma-separated labels. Each label uses the same country-name resolver as the person flags, with literal matching for unrecognised labels, and matches birth, migration or death countries during their relevant periods. These are researcher-defined matching targets, not verified geography or personal facts. Source-checked, undisputed event dates are still required.';
  form.append(countryNotice);
  if (record) {
    const notice = document.createElement('p');
    notice.className = 'historical-editor-notice';
    notice.textContent = 'Changing a source-checked field preserves its previous value as conflicting evidence until the citation is reviewed. Country conflicts remain visible but do not prevent researcher-defined country targeting; date conflicts still prevent timeline matching.';
    form.append(notice);
  }
  const worldwideLabel = document.createElement('label');
  worldwideLabel.className = 'administration-field-check';
  const worldwide = document.createElement('input');
  worldwide.type = 'checkbox';
  worldwide.name = 'worldwideSignificant';
  worldwide.checked = Boolean(record?.worldwideSignificant);
  worldwideLabel.append(worldwide, document.createTextNode(' Significant worldwide'));
  form.append(worldwideLabel);
  const media = eventAttachmentPicker(form, record?.media || [], record?.primaryImage || '',
    'Choose one attached image for this historical event card in the Life Events of people it is shown for. Removing its attachment link clears the card image.');
  const error = document.createElement('p');
  error.className = 'form-error';
  error.setAttribute('role', 'alert');
  const actions = document.createElement('div');
  actions.className = 'administration-form-actions';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'button button-primary';
  save.textContent = record ? 'Save event' : 'Add event';
  actions.append(save);
  if (record) {
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'button button-secondary';
    cancel.textContent = 'Cancel event edit';
    cancel.addEventListener('click', () => { historicalEventBeingEdited = null; renderAdministration(); });
    actions.append(cancel);
  }
  form.append(error, actions);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const input = Object.fromEntries(new FormData(form).entries());
      input.worldwideSignificant = worldwide.checked;
      const existing = historicalEventsList().find((item) => item.id === input.id.trim());
      if (!record && existing) throw new Error('That event ID already exists. Edit it or choose another ID.');
      if (record && JSON.stringify(existing) !== JSON.stringify(record)) throw new Error('The event changed since this form opened. Reload it before saving.');
      const next = { ...(record || {}), ...input };
      next.media = media.paths();
      next.primaryImage = media.primaryImage();
      if (record) {
        const changedFields = ['title', ...historicalEventTextFields].filter((field) =>
          typeof input[field] === 'string' && input[field].trim() !== record[field]);
        next.citations = record.citations.map((citation) => {
          const conflicts = [...citation.conflicts];
          for (const field of changedFields) {
            if (!citation.fields.includes(field)) continue;
            const previous = record[field];
            if (previous && !conflicts.some((conflict) => conflict.field === field && conflict.value === previous)) {
              conflicts.push({ field, value: previous, notes: 'Previous source-checked value; review this citation after the event was edited.' });
            }
          }
          return {
            ...citation,
            fields: citation.fields.filter((field) => !changedFields.includes(field) || Boolean(record[field])),
            conflicts
          };
        });
      }
      historicalEventNormalize(next);
      form.inert = true; save.disabled = true;
      next.media = await media.save();
      next.primaryImage = media.primaryImage();
      if (!form.isConnected || JSON.stringify(historicalEventsList().find((item) => item.id === input.id.trim())) !== JSON.stringify(existing)) {
        throw new Error('The historical event or editor changed during upload. Saved attachments remain in the media folder; reopen the editor to link them.');
      }
      const updated = historicalEventSave(next);
      historicalEventBeingEdited = null;
      historicalExpandedEvent = updated.id;
      renderAdministration();
      showToast('Historical event saved.');
    } catch (error) {
      historicalFormError(form, error);
      if (!form.isConnected) showToast(error.message);
    }
    finally { form.inert = false; save.disabled = false; }
  });
  return form;
}

function historicalEventImportExport() {
  const controls = document.createElement('div');
  controls.className = 'administration-form-actions';
  const exportButton = document.createElement('button');
  exportButton.type = 'button';
  exportButton.className = 'button button-secondary';
  exportButton.textContent = 'Export JSON';
  exportButton.addEventListener('click', () => {
    try {
      const blob = new Blob([JSON.stringify(historicalEventsExport(), null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'historical-events.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('Historical events could not be exported.', error);
      showToast(error.message || 'Historical events could not be exported.');
    }
  });
  const importLabel = document.createElement('label');
  importLabel.className = 'button button-secondary historical-import-label';
  importLabel.append(document.createTextNode('Import JSON'));
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.setAttribute('aria-label', 'Import historical events JSON');
  input.addEventListener('change', async () => {
    if (!input.files.length) return;
    try {
      const count = historicalEventsImport(JSON.parse(await input.files[0].text()));
      renderAdministration();
      showToast(`Imported ${count} historical event${count === 1 ? '' : 's'}.`);
    } catch (error) {
      console.error('Historical events could not be imported.', error);
      showToast(error.message || 'Historical events could not be imported.');
    } finally {
      input.value = '';
    }
  });
  importLabel.append(input);
  controls.append(exportButton, importLabel);
  return controls;
}

const historicalSourceFormFields = [
  ['type', 'Source type'], ['author', 'Author'], ['publication', 'Publication'],
  ['publisher', 'Publisher'], ['url', 'URL'], ['archive', 'Archive'],
  ['referenceId', 'Reference ID'], ['isbn', 'ISBN'], ['citationText', 'Citation text', true],
  ['accessDate', 'Access date (YYYY-MM-DD)'], ['notes', 'Source notes', true]
];

function historicalSourceFields(container, source = null) {
  const title = historicalFormField(container, 'Source title', 'sourceTitle', source?.title || '');
  for (const [name, label, multiline] of historicalSourceFormFields) {
    historicalFormField(container, label, `source_${name}`, source?.[name] || '', multiline);
  }
  return title;
}

function historicalSourceFieldValues(container) {
  const value = (name) => container.querySelector(`[name="${name}"]`)?.value || '';
  const result = { title: value('sourceTitle') };
  for (const [name] of historicalSourceFormFields) result[name] = value(`source_${name}`);
  return result;
}

function historicalSourceNewId(title) {
  const base = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '') || 'source';
  const used = new Set(historicalSourcesList().map((source) => source.id));
  let id = base;
  for (let index = 2; used.has(id); index++) id = `${base}-${index}`;
  return id;
}

function historicalSourceLabel(source, sources) {
  const duplicate = sources.filter((item) => item.title === source.title).length > 1;
  return `${source.title}${source.publisher ? ` — ${source.publisher}` : ''}${duplicate ? ` (${source.id})` : ''}`;
}

function historicalSourceEditor(source, eventId = '') {
  const container = document.createElement('details');
  container.className = 'historical-linked-source-editor';
  const summary = document.createElement('summary');
  summary.textContent = 'Edit source details';
  summary.setAttribute('aria-label', `Edit source ${source.title}`);
  container.append(summary);
  const form = document.createElement('form');
  form.className = 'administration-rule-form historical-source-editor';
  const sharedBy = historicalEventsList().filter((event) => event.citations.some((citation) => citation.sourceId === source.id)).length;
  const notice = document.createElement('p');
  notice.className = 'historical-editor-notice';
  notice.textContent = sharedBy > 1
    ? `This source is linked to ${sharedBy} historical events. Changes apply to every event that cites it.`
    : 'Changes to this source apply to every event that cites it.';
  form.append(notice);
  historicalSourceFields(form, source).required = true;
  const error = document.createElement('p');
  error.className = 'form-error';
  error.setAttribute('role', 'alert');
  const actions = document.createElement('div');
  actions.className = 'administration-form-actions';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'button button-primary';
  save.textContent = 'Save source';
  actions.append(save);
  if (!sharedBy) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button button-secondary administration-danger';
    remove.textContent = 'Delete source';
    remove.setAttribute('aria-label', `Delete source ${source.title}`);
    remove.addEventListener('click', () => {
      if (!window.confirm(`Delete historical source "${source.title}"?`)) return;
      try {
        historicalSourceDelete(source.id);
        historicalRefreshEvidence();
        showToast('Historical source deleted.');
      } catch (error) {
        historicalFormError(form, error);
      }
    });
    actions.append(remove);
  }
  form.append(error, actions);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      if (JSON.stringify(historicalSourcesList().find((item) => item.id === source.id)) !== JSON.stringify(source)) {
        throw new Error('The source changed since this form opened. Reload it before saving.');
      }
      historicalSourceSave({ ...historicalSourceFieldValues(form), id: source.id });
      if (eventId) historicalExpandedEvent = eventId;
      historicalRefreshEvidence();
      showToast('Historical source saved.');
    } catch (error) {
      historicalFormError(form, error);
    }
  });
  container.append(form);
  return container;
}

function historicalUnlinkedSources(sources, events) {
  const cited = new Set(events.flatMap((event) => event.citations.map((citation) => citation.sourceId)));
  const unlinked = sources.filter((source) => !cited.has(source.id));
  if (!unlinked.length) return null;
  const section = document.createElement('section');
  section.className = 'historical-sources-manager';
  const heading = document.createElement('h3');
  heading.textContent = 'Unlinked sources';
  const explanation = document.createElement('p');
  explanation.textContent = 'These sources are not cited by any historical event. Link them to an event with "Link a source", or delete them.';
  section.append(heading, explanation);
  const list = document.createElement('ul');
  list.className = 'historical-unlinked-sources';
  for (const source of unlinked) {
    const item = document.createElement('li');
    item.dataset.historicalSourceId = source.id;
    const label = document.createElement('strong');
    label.textContent = historicalSourceLabel(source, sources);
    item.append(label, historicalSourceEditor(source));
    list.append(item);
  }
  section.append(list);
  return section;
}

function historicalCitationEditor(eventRecord, citationIndex, sources) {
  const citation = citationIndex === null ? null : eventRecord.citations[citationIndex];
  const container = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = citation ? 'Edit citation' : 'Link a source';
  container.append(summary);
  container.addEventListener('toggle', () => {
    if (container.open && !container.querySelector('form')) container.append(historicalCitationForm(eventRecord, citationIndex, citation, sources));
  });
  return container;
}

function historicalCitationForm(eventRecord, citationIndex, citation, sources) {
  const form = document.createElement('form');
  form.className = 'administration-rule-form historical-citation-form';
  const sourceLabel = document.createElement('label');
  sourceLabel.className = 'administration-field';
  sourceLabel.append(document.createTextNode('Source'));
  const sourceSelect = document.createElement('select');
  sourceSelect.name = 'sourceId';
  sourceSelect.required = true;
  sourceSelect.setAttribute('aria-label', 'Source');
  sourceSelect.append(new Option('Choose a source', ''));
  if (!citation) sourceSelect.append(new Option('+ Create a new source', '__new__'));
  if (citation && !sources.some((source) => source.id === citation.sourceId)) {
    sourceSelect.append(new Option(`Unavailable source: ${citation.sourceId}`, citation.sourceId));
  }
  for (const source of sources) sourceSelect.append(new Option(historicalSourceLabel(source, sources), source.id));
  sourceSelect.value = citation?.sourceId || '';
  sourceLabel.append(sourceSelect);
  form.append(sourceLabel);
  const newSource = document.createElement('fieldset');
  newSource.className = 'administration-rule-form historical-new-source';
  newSource.hidden = true;
  newSource.disabled = true;
  const newSourceLegend = document.createElement('legend');
  newSourceLegend.textContent = 'New source';
  newSource.append(newSourceLegend);
  const newSourceTitle = historicalSourceFields(newSource);
  sourceSelect.addEventListener('change', () => {
    const creating = sourceSelect.value === '__new__';
    newSource.hidden = !creating;
    newSource.disabled = !creating;
    newSourceTitle.required = creating;
  });
  form.append(newSource);
  historicalFormField(form, 'Checked event fields (comma-separated; leave empty for further reading)', 'fields', citation?.fields.join(', ') || '');
  historicalFormField(form, 'Citation notes', 'notes', citation?.notes || '', true);
  const conflicts = document.createElement('fieldset');
  conflicts.className = 'historical-citation-conflicts';
  const legend = document.createElement('legend');
  legend.textContent = 'Conflicting evidence';
  conflicts.append(legend);
  const rows = document.createElement('div');
  function addConflict(conflict = {}) {
    const row = document.createElement('div');
    row.className = 'administration-rule-form historical-conflict-row';
    historicalFormField(row, 'Field', 'conflictField', conflict.field || '');
    historicalFormField(row, 'Alternative value', 'conflictValue', conflict.value || '');
    historicalFormField(row, 'Explanation', 'conflictNotes', conflict.notes || '');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button button-secondary';
    remove.textContent = 'Remove conflict';
    remove.addEventListener('click', () => row.remove());
    row.append(remove);
    rows.append(row);
  }
  for (const conflict of citation?.conflicts || []) addConflict(conflict);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button button-secondary';
  add.textContent = 'Add conflicting evidence';
  add.addEventListener('click', () => addConflict());
  conflicts.append(rows, add);
  form.append(conflicts);
  const error = document.createElement('p');
  error.className = 'form-error';
  error.setAttribute('role', 'alert');
  form.append(error);
  const actions = document.createElement('div');
  actions.className = 'administration-form-actions';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'button button-primary';
  save.textContent = citation ? 'Save citation' : 'Link source';
  actions.append(save);
  if (citation) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button button-secondary administration-danger';
    remove.textContent = 'Delete citation';
    remove.addEventListener('click', () => {
      if (!window.confirm('Delete this citation? The source itself will be kept.')) return;
      try {
        const updated = historicalEventsList().find((item) => item.id === eventRecord.id);
        if (!updated) throw new Error('Historical event was not found.');
        if (JSON.stringify(updated.citations[citationIndex]) !== JSON.stringify(citation)) throw new Error('The citation changed since this form opened. Reload it before deleting.');
        updated.citations.splice(citationIndex, 1);
        const saved = historicalEventSave(updated);
        historicalExpandedEvent = eventRecord.id;
        historicalRefreshEvidence(saved);
        showToast('Historical citation deleted.');
      } catch (error) {
        historicalFormError(form, error);
      }
    });
    actions.append(remove);
  }
  form.append(actions);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const updated = historicalEventsList().find((item) => item.id === eventRecord.id);
      if (!updated) throw new Error('Historical event was not found.');
      if (citation && JSON.stringify(updated.citations[citationIndex]) !== JSON.stringify(citation)) throw new Error('The citation changed since this form opened. Reload it before saving.');
      const data = new FormData(form);
      const evidence = [...rows.querySelectorAll('.historical-conflict-row')].map((row) => ({
        field: row.querySelector('[name="conflictField"]').value,
        value: row.querySelector('[name="conflictValue"]').value,
        notes: row.querySelector('[name="conflictNotes"]').value
      }));
      const next = {
        sourceId: data.get('sourceId'),
        fields: String(data.get('fields')).split(',').map((field) => field.trim()).filter(Boolean),
        notes: String(data.get('notes')),
        conflicts: evidence
      };
      let createdSource = '';
      if (next.sourceId === '__new__') {
        const values = historicalSourceFieldValues(newSource);
        if (!values.title.trim()) throw new Error('Enter a title for the new source.');
        createdSource = historicalSourceNewId(values.title);
        historicalSourceSave({ ...values, id: createdSource });
        next.sourceId = createdSource;
      }
      if (citationIndex === null) updated.citations.push(next);
      else updated.citations[citationIndex] = next;
      let saved;
      try {
        saved = historicalEventSave(updated);
      } catch (error) {
        if (createdSource) {
          try { historicalSourceDelete(createdSource); } catch (rollback) { console.error('New historical source could not be removed after a failed link.', rollback); }
        }
        throw error;
      }
      historicalExpandedEvent = eventRecord.id;
      historicalRefreshEvidence(saved);
      showToast('Historical citation saved.');
    } catch (error) {
      historicalFormError(form, error);
    }
  });
  return form;
}

function historicalCitationDescription(citation, source) {
  const paragraph = document.createElement('p');
  if (!source) {
    paragraph.textContent = `Unavailable source: ${citation.sourceId}`;
  } else {
    const label = `${source.title}${source.publisher ? ` — ${source.publisher}` : ''}`;
    if (source.url) {
      const link = document.createElement('a');
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = label;
      paragraph.append(link);
    } else {
      paragraph.append(document.createTextNode(label));
    }
  }
  paragraph.append(document.createTextNode(` (source ID: ${citation.sourceId}; checked fields: ${citation.fields.join(', ') || 'not specified'}). ${citation.notes}`));
  if (source) {
    const metadata = [
      ['Type', source.type], ['Author', source.author], ['Publication', source.publication],
      ['Archive', source.archive], ['Reference', source.referenceId], ['ISBN', source.isbn],
      ['Citation', source.citationText], ['Accessed', source.accessDate], ['Source notes', source.notes]
    ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
    if (metadata.length) paragraph.append(document.createTextNode(` ${metadata.join('; ')}.`));
  }
  for (const conflict of citation.conflicts) {
    const warning = document.createElement('span');
    warning.textContent = ` Conflicting evidence — ${conflict.field}: ${conflict.value}. ${conflict.notes}`;
    paragraph.append(warning);
  }
  return paragraph;
}

function openHistoricalEventDetails(eventId) {
  try {
    const event = historicalEventsList().find((item) => item.id === eventId);
    if (!event) throw new Error('Historical event was not found.');
    const sources = new Map(historicalSourcesList().map((source) => [source.id, source]));
    const dialog = document.querySelector('#historicalEventDetailsDialog');
    dialog.querySelector('#historicalEventDetailsTitle').textContent = event.title;
    const body = dialog.querySelector('#historicalEventDetailsBody');
    body.replaceChildren();
    const fields = document.createElement('dl');
    fields.className = 'historical-event-detail-fields';
    const values = [
      ['Event ID', event.id], ['Short title', event.shortTitle],
      ['Start date', event.startDate || 'Unknown'], ['End date', event.endDate || 'Unknown'],
      ['Country', event.country], ['State / province', event.stateProvince], ['Region', event.region], ['City', event.city],
      ['Scope', event.scope], ['Category', event.category], ['Significant worldwide', event.worldwideSignificant ? 'Yes' : 'No'],
      ['Description', event.description], ['Historical significance', event.historicalSignificance],
      ['Potential areas of research', event.impactTypes.join(', ')],
      ['Default impact commentary', event.defaultImpactCommentary.join('\n')], ['Tags', event.tags.join(', ')],
      ['Created by', event.createdBy], ['Created', event.createdDate], ['Modified', event.modifiedDate]
    ];
    for (const [label, value] of values) {
      if (!value) continue;
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      fields.append(term, description);
    }
    const heading = document.createElement('h3');
    heading.textContent = 'Sources and citations';
    body.append(fields, heading);
    if (!event.citations.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No citations recorded; event details remain unverified.';
      body.append(empty);
    }
    for (const citation of event.citations) body.append(historicalCitationDescription(citation, sources.get(citation.sourceId)));
    const media = renderEventMedia({ mediaPaths: event.media }); if (media) body.append(media);
    body.append(eventFavouriteButton('historical', event.id));
    dialog.showModal();
    dialog.querySelector('.historical-event-dialog-x')?.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  } catch (error) {
    console.error('Historical event details could not be opened.', error);
    showToast(error.message || 'Historical event details could not be opened.');
  }
}

function historicalEventsPanel() {
  const panel = document.createElement('section');
  panel.className = 'administration-panel';
  panel.append(administrationPanelHeading('Historical Events', 'Supplied event details are unverified unless a citation identifies the fields checked. Historical context is not evidence that an event affected any person.', historicalEventImportExport()));
  let events;
  let sourceList;
  try {
    events = historicalEventsList();
    sourceList = historicalSourcesList();
  } catch (error) {
    console.error('Historical event repository could not be read.', error);
    const message = document.createElement('p');
    message.className = 'form-error';
    message.textContent = 'Historical events could not be read. The saved repository has not been changed.';
    panel.append(message);
    return panel;
  }
  const count = document.createElement('p');
  count.textContent = `${events.length.toLocaleString()} historical events`;
  panel.append(count, historicalEventEditor(null));
  const list = document.createElement('div');
  list.className = 'administration-rule-table historical-events-table';
  list.dataset.administrationSortGroup = 'historical-events';
  const head = document.createElement('div');
  head.className = 'administration-rule-row administration-rule-head historical-event-row';
  const rendered = [];
  const sortRows = () => {
    const values = {
      title: (item) => item.event.title, dates: (item) => item.event.startDate ? `${item.event.startDate} ${item.event.endDate}` : '',
      place: (item) => item.place, category: (item) => item.event.category
    };
    for (const item of administrationSorted('historical-events', rendered, values)) list.append(item.row, item.details);
  };
  for (const [key, label] of [['title', 'Event'], ['dates', 'Dates'], ['place', 'Place'], ['category', 'Category'], ['', '']]) {
    const cell = document.createElement('span');
    if (key) cell.append(administrationSortButton('historical-events', key, label, sortRows));
    head.append(cell);
  }
  list.append(head);
  if (!events.length) {
    const empty = document.createElement('p');
    empty.className = 'administration-empty';
    empty.textContent = 'No historical events. Add one above.';
    list.append(empty);
  }
  const sources = new Map(sourceList.map((source) => [source.id, source]));
  for (const event of events) {
    const item = document.createElement('div');
    item.className = 'administration-rule-row historical-event-row';
    item.dataset.historicalEventId = event.id;
    const place = [event.city, event.region, event.stateProvince, event.country].filter(Boolean).join(', ');
    const date = `${event.startDate || 'Unknown date'}${event.endDate && event.endDate !== event.startDate ? ` to ${event.endDate}` : ''}`;
    for (const [value, className] of [[event.title, 'administration-rule-keyword'], [date, ''], [place || 'Unknown place', ''], [event.category || '', '']]) {
      const cell = document.createElement('span');
      cell.className = className;
      cell.textContent = value;
      item.append(cell);
    }
    const details = document.createElement('div');
    details.className = 'historical-event-details';
    details.hidden = event.id !== historicalExpandedEvent;
    const actions = document.createElement('div');
    actions.className = 'administration-rule-actions';
    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'button button-secondary administration-small';
    view.textContent = 'View';
    view.setAttribute('aria-label', `View event ${event.title}`);
    view.setAttribute('aria-expanded', String(!details.hidden));
    view.addEventListener('click', () => {
      const open = details.hidden;
      for (const expanded of list.querySelectorAll('.historical-event-details:not([hidden])')) expanded.hidden = true;
      for (const button of list.querySelectorAll('.historical-event-row button[aria-expanded="true"]')) button.setAttribute('aria-expanded', 'false');
      details.hidden = !open;
      view.setAttribute('aria-expanded', String(open));
      historicalExpandedEvent = open ? event.id : '';
      if (open) list.scrollLeft = 0;
    });
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'button button-secondary administration-small';
    edit.textContent = 'Edit event';
    edit.setAttribute('aria-label', `Edit event ${event.title}`);
    edit.addEventListener('click', () => {
      historicalEventBeingEdited = event;
      historicalExpandedEvent = event.id;
      renderAdministration();
      document.querySelector('.historical-event-details .historical-event-editor input[name="title"]')?.focus();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button button-secondary administration-small administration-danger';
    remove.textContent = 'Delete event';
    remove.setAttribute('aria-label', `Delete event ${event.title}`);
    remove.addEventListener('click', () => {
      if (!window.confirm(`Delete historical event "${event.title}"?`)) return;
      try {
        historicalEventDelete(event.id);
        historicalEventBeingEdited = null;
        historicalExpandedEvent = '';
        renderAdministration();
        showToast('Historical event deleted.');
      } catch (error) {
        console.error('Historical event could not be deleted.', error);
        showToast(error.message || 'Historical event could not be deleted.');
      }
    });
    actions.append(view, edit, remove);
    item.append(actions);
    if (historicalEventBeingEdited?.id === event.id) details.append(historicalEventEditor(historicalEventBeingEdited));
    if (event.description) {
      const description = document.createElement('p');
      description.textContent = event.description;
      details.append(description);
    }
    if (event.category || event.historicalSignificance) {
      const significance = document.createElement('p');
      significance.textContent = [event.category && `Category: ${event.category}`, event.historicalSignificance && `Historical significance: ${event.historicalSignificance}`].filter(Boolean).join(' — ');
      details.append(significance);
    }
    if (event.impactTypes.length) {
      const impacts = document.createElement('p');
      impacts.textContent = `Potential areas of research: ${event.impactTypes.join(', ')}`;
      details.append(impacts);
    }
    const citations = document.createElement('div');
    citations.className = 'historical-event-sources';
    const citationHeading = document.createElement('strong');
    citationHeading.textContent = 'Linked sources and citations';
    citations.append(citationHeading);
    if (!event.citations.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No citations recorded; all event details remain unverified.';
      citations.append(empty);
    }
    for (const [citationIndex, citation] of event.citations.entries()) {
      const linked = document.createElement('div');
      linked.className = 'historical-linked-source';
      linked.append(historicalCitationDescription(citation, sources.get(citation.sourceId)), historicalCitationEditor(event, citationIndex, sourceList));
      if (sources.has(citation.sourceId)) linked.append(historicalSourceEditor(sources.get(citation.sourceId), event.id));
      citations.append(linked);
    }
    citations.append(historicalCitationEditor(event, null, sourceList));
    details.append(citations);
    list.append(item, details);
    rendered.push({ event, row: item, details, place });
  }
  sortRows();
  panel.append(list);
  const unlinked = historicalUnlinkedSources(sourceList, events);
  if (unlinked) panel.append(unlinked);
  return panel;
}
