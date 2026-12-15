(function () {
  "use strict";

  const API_CONFIG = {
    subjectAreasUrl: "https://worldacademy.uk/api/v1/subject-areas",
    coursesUrl: "https://worldacademy.uk/api/v1/courses",
    searchCoursesUrl: "https://worldacademy.uk/api/v1/search-courses-ph",
    enquiryHandler: null,
    registrationHandler: null
  };

  const state = {
    subjectAreas: [],
    courses: [],
    selectedSubjectId: null,
    selectedCourse: null,
    courseNextPage: null,
    courseTotal: null,
    coursePageCount: null,
    isLoadingAllCourses: false,
    searchQuery: "",
    isSearching: false,
    searchResults: [],
    searchCurrentPage: 1,
    searchHasNextPage: false,
    isLoadingSearchPage: false,
    searchRequestId: 0
  };

  const priorityNames = ["Human Resources", "Human Resource Management", "Supply Chain", "Supply Chain & Logistics", "Project Management", "Finance & Accounting"];
  const coursePageBatchSize = 3;
  const fallbackImage = "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=900&q=80";

  function initializeLandingPage() {
    document.querySelectorAll("[data-wa-ph-advisor]").forEach(function (button) {
      button.addEventListener("click", function () { openContactModal(null); });
    });

    document.getElementById("wa-ph-contact-form").addEventListener("submit", submitContactEnquiry);
    document.getElementById("wa-ph-course-search-form").addEventListener("submit", function (event) {
      event.preventDefault();
      searchCourses(document.getElementById("wa-ph-course-search-input").value);
    });
    document.getElementById("wa-ph-course-search-clear").addEventListener("click", clearCourseSearch);
    document.getElementById("wa-ph-course-search-input").addEventListener("input", function (event) {
      const clearButton = document.getElementById("wa-ph-course-search-clear");
      clearButton.hidden = !event.target.value.trim();
    });
    loadData();
  }

  async function fetchJson(url) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Request failed (" + response.status + ")");
        return await response.json();
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise(function (resolve) { setTimeout(resolve, 500 * (attempt + 1)); });
      }
    }
    throw lastError;
  }

  async function fetchSubjectAreas() {
    const data = await fetchJson(API_CONFIG.subjectAreasUrl);
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.records)) return data.records;
    if (Array.isArray(data.data)) return data.data;
    return [];
  }

  async function fetchCourses(page) {
    const separator = API_CONFIG.coursesUrl.includes("?") ? "&" : "?";
    const data = await fetchJson(API_CONFIG.coursesUrl + separator + "page=" + (page || 1));
    const records = Array.isArray(data.records)
      ? data.records
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data)
          ? data
          : [];
    const total = Number(data.total);
    const pageSize = Number(data.rows_per_page) || records.length || 30;
    const currentPage = Number(data.current_page || page || 1);
    const hasNext = (Number.isFinite(total) && total > currentPage * pageSize)
      || Boolean(data.next_page_url)
      || records.length >= pageSize;
    return {
      records: records,
      total: Number.isFinite(total) ? total : null,
      pageCount: Number.isFinite(total) && total > 0 ? Math.ceil(total / pageSize) : null,
      nextPage: hasNext ? currentPage + 1 : null
    };
  }

  async function fetchSearchCourses(searchItem, page) {
    const url = new URL(API_CONFIG.searchCoursesUrl);
    url.searchParams.set("page", String(page || 1));
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ searchItem: searchItem })
    });
    if (!response.ok) throw new Error("Search request failed (" + response.status + ")");
    const data = await response.json();
    const records = Array.isArray(data.records)
      ? data.records
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data)
          ? data
          : [];
    const currentPage = Number(data.current_page || page || 1);
    const lastPage = Number(data.last_page);
    return {
        records: records,
        currentPage: currentPage,
        hasNextPage: Boolean(data.next_page_url)
          || (Number.isFinite(lastPage) && lastPage > currentPage)
    };
  }

  async function searchCourses(searchItem) {
    const query = String(searchItem || "").trim();
    if (!query) {
      clearCourseSearch();
      return;
    }

    state.searchQuery = query;
    const requestId = ++state.searchRequestId;
    state.isSearching = true;
    state.isLoadingSearchPage = false;
    state.searchResults = [];
    state.searchCurrentPage = 1;
    state.searchHasNextPage = false;
    document.getElementById("wa-ph-course-search-clear").hidden = false;
    document.getElementById("wa-ph-course-title").textContent = 'Search: "' + query + '"';
    const status = document.getElementById("wa-ph-course-status");
    status.hidden = false;
    status.textContent = "Searching courses...";
    document.getElementById("wa-ph-course-grid").replaceChildren();
    document.getElementById("wa-ph-course-count").textContent = "Searching...";

    try {
      const result = await fetchSearchCourses(query, 1);
      if (state.searchRequestId !== requestId) return;
      state.searchResults = mergeUniqueCourses([], result.records);
      state.searchCurrentPage = result.currentPage;
      state.searchHasNextPage = result.hasNextPage;
      renderCourses(state.searchResults);
    } catch (error) {
      if (state.searchRequestId !== requestId) return;
      console.error("Course search error:", error);
      const status = document.getElementById("wa-ph-course-status");
      status.hidden = false;
      status.textContent = "Courses could not be searched. Please try again.";
      document.getElementById("wa-ph-course-grid").replaceChildren();
      document.getElementById("wa-ph-course-count").textContent = "";
    } finally {
      if (state.searchRequestId === requestId) state.isSearching = false;
    }
  }

  function clearCourseSearch() {
    state.searchRequestId += 1;
    state.searchQuery = "";
    state.isSearching = false;
    state.searchResults = [];
    state.searchCurrentPage = 1;
    state.searchHasNextPage = false;
    state.isLoadingSearchPage = false;
    const input = document.getElementById("wa-ph-course-search-input");
    input.value = "";
    document.getElementById("wa-ph-course-search-clear").hidden = true;

    if (state.selectedSubjectId) {
      handleSubjectSelection(state.selectedSubjectId, null, false);
    } else {
      document.getElementById("wa-ph-course-title").textContent = "Courses";
      renderCourses(state.courses);
    }
  }

  async function loadData() {
    try {
      state.subjectAreas = await fetchSubjectAreas();
      renderSubjectAreas();

      const initial = state.subjectAreas.find(function (subject) {
        const name = getSubjectName(subject);
        return priorityNames.some(function (priority) {
            return name.toLowerCase().includes(priority.toLowerCase());
        });
      }) || state.subjectAreas[0];

      if (initial) {
        handleSubjectSelection(getSubjectId(initial), null, false);
      } else {
        renderCourses([]);
      }
    } catch (error) {
      console.error("Landing page data error:", error);
      document.getElementById("wa-ph-subject-status").textContent = "Subject areas could not be loaded.";
    }

    try {
      const pageResult = await fetchCourses(1);
      state.courses = mergeUniqueCourses([], pageResult.records);
      state.courseNextPage = pageResult.nextPage;
      state.courseTotal = pageResult.total;
      state.coursePageCount = pageResult.pageCount;
      if (state.selectedSubjectId) {
        renderCourses(filterCoursesBySubject(state.selectedSubjectId));
      } else {
        renderCourses(state.courses);
      }
      if (state.courseNextPage) loadAllCoursePages();
    } catch (error) {
      console.error("Course data error:", error);
      document.getElementById("wa-ph-course-status").textContent = "Courses could not be loaded.";
    }
  }

  function getSubjectId(subject) {
    return subject.id ?? subject.subject_area_id ?? subject.subjectId ?? null;
  }
  function getSubjectName(subject) {
    return String(subject.name ?? subject.title ?? subject.subject_name ?? "Subject Area");
  }
  function getSubjectDescription(subject) {
    return String(subject.description ?? subject.short_description ?? "");
  }
  function getSubjectImage(subject) {
    return subject.image ?? subject.picture ?? subject.thumbnail ?? subject.image_url ?? null;
  }
  function getCourseSubjectId(course) {
    return course.subject_area_id ?? course.subject_id ?? course.subjectId ?? course.subject?.id ?? null;
  }
  function getCourseImage(course) {
    if (course.picture) {
      return /^https?:\/\//i.test(course.picture)
        ? course.picture
        : "https://worldacademy.uk/storage/" + course.picture;
    }
    return course.image_url ?? course.image ?? course.thumbnail ?? fallbackImage;
  }
  function getCoursePrice(course) {
    console.log(course.amount_php);
    
    return course.amount_php ?? null;
    // return 20;
  }
  function getRegularCoursePrice(course) {
    console.log(course.regular_amount_php);
    return course.regular_amount_php ?? null;
    // return 10;
  }

  function formatCourseStartDate(value) {
    if (!value) return "";
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    const date = dateOnly
      ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])))
      : new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-PH", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }).format(date);
  }

  function getCourseKey(course) {
    if (course.id !== null && course.id !== undefined) return "id:" + String(course.id);
    if (course.slug) return "slug:" + String(course.slug).toLowerCase();

    const name = String(course.name ?? course.title ?? "").trim().toLowerCase();
    const subjectId = getCourseSubjectId(course);
    return "name:" + name + ":subject:" + String(subjectId ?? "");
  }

  function mergeUniqueCourses(existingCourses, incomingCourses) {
    const merged = [];
    const seen = new Set();
    (existingCourses || []).concat(incomingCourses || []).forEach(function (course) {
      const key = getCourseKey(course);
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(course);
    });
    return merged;
  }

  function subjectInitial(name) {
    const words = name.replace(/[^a-zA-Z0-9 &]/g, "").split(/\s+/).filter(Boolean);
    return words.slice(0, 2).map(function (word) { return word[0]; }).join("").toUpperCase();
  }

  function renderSubjectAreas() {
    const grid = document.getElementById("wa-ph-subject-grid");
    const status = document.getElementById("wa-ph-subject-status");
    grid.replaceChildren();
    status.hidden = true;

    if (!state.subjectAreas.length) {
      grid.innerHTML = '<div class="wa-ph-empty-state">No subject areas are currently available.</div>';
      return;
    }

    state.subjectAreas.forEach(function (subject) {
      const id = getSubjectId(subject);
      const name = getSubjectName(subject);
      const description = getSubjectDescription(subject);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "wa-ph-subject-card";
      card.dataset.subjectId = String(id);

      const icon = document.createElement("span");
      // icon.className = "wa-ph-subject-card-icon";
      // icon.textContent = subjectInitial(name);

      const title = document.createElement("h3");
      title.textContent = name;
      const copy = document.createElement("p");
      copy.textContent = description || "Explore available professional programmes.";
      const action = document.createElement("span");
      action.className = "wa-ph-subject-card-action";
      action.textContent = "Explore courses ->";

      card.append(icon, title, copy, action);
      card.addEventListener("click", function () { handleSubjectSelection(id, card); });
      grid.appendChild(card);
    });
  }

  function handleSubjectSelection(subjectId, sourceCard, shouldScroll) {
    if (state.searchQuery) {
      clearCourseSearch();
    }
    state.selectedSubjectId = String(subjectId);
    document.querySelectorAll(".wa-ph-subject-card").forEach(function (card) {
      const active = card.dataset.subjectId === state.selectedSubjectId;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const subject = state.subjectAreas.find(function (item) {
      return String(getSubjectId(item)) === state.selectedSubjectId;
    });
    const name = subject ? getSubjectName(subject) : "Selected Subject";
    document.getElementById("wa-ph-course-title").textContent = name + " Courses";

    const filtered = filterCoursesBySubject(subjectId);
    renderCourses(filtered);

    if (shouldScroll !== false) {
      document.getElementById("wa-ph-courses").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function filterCoursesBySubject(subjectId) {
    return state.courses.filter(function (course) {
      return String(getCourseSubjectId(course)) === String(subjectId);
    });
  }

  function stripHtml(html) {
    if (!html) return "";
    const div = document.createElement("div");
    div.innerHTML = String(html);
    return (div.textContent || div.innerText || "").replace(/\s+/g, " ").trim();
  }

  function sanitizeRichText(html) {
    if (!html) return "";
    const allowedTags = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "UL", "OL", "LI", "H3", "H4", "SPAN"]);
    const template = document.createElement("template");
    template.innerHTML = String(html);
    template.content.querySelectorAll("*").forEach(function (element) {
      if (!allowedTags.has(element.tagName)) {
        element.replaceWith(document.createTextNode(element.textContent || ""));
      } else {
        Array.from(element.attributes).forEach(function (attribute) {
          element.removeAttribute(attribute.name);
        });
      }
    });
    return template.innerHTML;
  }

  function renderCourses(courses) {
    const grid = document.getElementById("wa-ph-course-grid");
    const status = document.getElementById("wa-ph-course-status");
    const count = document.getElementById("wa-ph-course-count");
    grid.replaceChildren();
    courses = mergeUniqueCourses([], courses);

    const isLoadingCurrentCourses = !state.searchQuery && state.isLoadingAllCourses;
    status.hidden = !isLoadingCurrentCourses;
    count.textContent = isLoadingCurrentCourses && !courses.length
      ? "Loading courses..."
      : courses.length + (courses.length === 1 ? " programme" : " programmes");

    if (!courses.length) {
      if (isLoadingCurrentCourses) return;
      grid.innerHTML = '<div class="wa-ph-empty-state"><strong>No courses found</strong><br><span>Try another subject area or check back soon.</span></div>';
      appendLoadMoreButton(grid);
      return;
    }

    courses.forEach(function (course) {
      const column = document.createElement("div");
      column.className = "col-md-6 col-xl-4";

      const card = document.createElement("article");
      card.className = "wa-ph-course-card";

      const imageWrap = document.createElement("div");
      imageWrap.className = "wa-ph-course-image-wrap";
      const image = document.createElement("img");
      image.className = "wa-ph-course-image";
      image.src = getCourseImage(course);
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", function () { image.src = fallbackImage; });

      const badge = document.createElement("span");
      badge.className = "wa-ph-course-badge";
      badge.textContent = course.type === "c" ? "Self Paced" : "Live session";
      // imageWrap.append(image, badge);

      const content = document.createElement("div");
      content.className = "wa-ph-course-content";
      const meta = document.createElement("div");
      meta.className = "wa-ph-course-meta";
      const duration = document.createElement("span");
      duration.textContent = "Duration: " + (course.length || course.duration || "Not Specified");
      meta.appendChild(duration);
      if (course.type !== "c") {
        const startDate = formatCourseStartDate(course.start_date);
        if (startDate) {
          const start = document.createElement("span");
          start.textContent = "Starts: " + startDate;
          meta.appendChild(start);
        }
      }

      const title = document.createElement("h3");
      title.textContent = course.name || course.title || "Course";
      const description = document.createElement("p");
      description.className = "wa-ph-course-description";
      description.textContent = stripHtml(course.short_description || course.description || "View details to learn more about this programme.");

      const footer = document.createElement("div");
      footer.className = "wa-ph-course-footer";
      const price = document.createElement("div");
      price.className = "wa-ph-course-price";
      const priceLabel = document.createElement("span");
      priceLabel.textContent = "Course fee";
      price.appendChild(priceLabel);

      const regularFee = getRegularCoursePrice(course);
      const specialFee = getCoursePrice(course);
      if (regularFee !== null && String(regularFee).trim() !== "") {
        const regularLine = document.createElement("span");
        regularLine.className = "wa-ph-course-price-regular";
        regularLine.textContent = "Regular: PHP " + String(regularFee);
        price.appendChild(regularLine);
      }
      if (specialFee !== null && String(specialFee).trim() !== "") {
        const specialLine = document.createElement("strong");
        specialLine.className = "wa-ph-course-price-special";
        specialLine.textContent = "Special: PHP " + String(specialFee);
        price.appendChild(specialLine);
      }
      if ((regularFee === null || String(regularFee).trim() === "")
        && (specialFee === null || String(specialFee).trim() === "")) {
        const unavailable = document.createElement("strong");
        unavailable.textContent = "Contact us";
        price.appendChild(unavailable);
      }

      const actions = document.createElement("div");
      actions.className = "wa-ph-course-actions";
      ["Contact", "Register", "Details"].forEach(function (label) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn" + (label === "Register" ? " wa-ph-course-register" : "");
        button.textContent = label;
        if (label === "Contact") button.addEventListener("click", function () { openContactModal(course); });
        if (label === "Register") button.addEventListener("click", function () { handleCourseRegistration(course); });
        if (label === "Details") button.addEventListener("click", function () { openCourseDetails(course); });
        actions.appendChild(button);
      });

      footer.appendChild(price);
      content.append(meta, title, description, footer, actions);
      card.append(content, badge);
      column.appendChild(card);
      grid.appendChild(column);
    });

    if (!state.isLoadingAllCourses || state.searchQuery) appendLoadMoreButton(grid);
  }

  function appendLoadMoreButton(grid) {
    const hasNextPage = state.searchQuery ? state.searchHasNextPage : Boolean(state.courseNextPage);
    if (!hasNextPage) return;
    const loadColumn = document.createElement("div");
    loadColumn.className = "col-12";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn wa-ph-primary-btn d-block mx-auto";
    button.dataset.waPhLoadMore = "true";
    button.disabled = state.isLoadingSearchPage;
    button.textContent = state.isLoadingSearchPage ? "Loading..." : "Load More Courses";
    button.addEventListener("click", function () {
      if (state.searchQuery) {
        loadNextSearchPage();
      } else {
        loadNextCourses();
      }
    });
    loadColumn.appendChild(button);
    grid.appendChild(loadColumn);
  }

  async function loadNextSearchPage() {
    if (!state.searchQuery || !state.searchHasNextPage || state.isLoadingSearchPage) return;

    const query = state.searchQuery;
    const requestId = state.searchRequestId;
    const nextPage = state.searchCurrentPage + 1;
    state.isLoadingSearchPage = true;
    const button = document.querySelector("#wa-ph-course-grid [data-wa-ph-load-more]");
    if (button) {
      button.disabled = true;
      button.textContent = "Loading...";
    }

    try {
      const result = await fetchSearchCourses(query, nextPage);
      if (state.searchRequestId !== requestId) return;
      state.searchResults = mergeUniqueCourses(state.searchResults, result.records);
      state.searchCurrentPage = result.currentPage;
      state.searchHasNextPage = result.hasNextPage;
      state.isLoadingSearchPage = false;
      renderCourses(state.searchResults);
    } catch (error) {
      if (state.searchRequestId !== requestId) return;
      console.error("Course search pagination error:", error);
      if (button) {
        button.disabled = false;
        button.textContent = "Try Loading More Again";
      }
    } finally {
      if (state.searchRequestId === requestId) state.isLoadingSearchPage = false;
    }
  }

  async function loadAllCoursePages() {
    if (state.searchQuery) return;
    state.isLoadingAllCourses = true;
    renderCourses(state.selectedSubjectId ? filterCoursesBySubject(state.selectedSubjectId) : state.courses);
    try {
      while (state.courseNextPage) {
        const firstPage = state.courseNextPage;
        const remainingPages = state.coursePageCount
          ? Math.max(1, state.coursePageCount - firstPage + 1)
          : coursePageBatchSize;
        const pagesToFetch = Math.min(coursePageBatchSize, remainingPages);
        const pageResults = await Promise.all(
          Array.from({ length: pagesToFetch }, function (_, index) {
            return fetchCourses(firstPage + index);
          })
        );
        pageResults.forEach(function (pageResult) {
          state.courses = mergeUniqueCourses(state.courses, pageResult.records);
        });
        state.courseNextPage = pageResults[pageResults.length - 1].nextPage;
        if (!state.searchQuery) {
          renderCourses(state.selectedSubjectId ? filterCoursesBySubject(state.selectedSubjectId) : state.courses);
        }
      }
    } catch (error) {
      console.error("Course pagination error:", error);
    } finally {
      state.isLoadingAllCourses = false;
      if (!state.searchQuery) {
        renderCourses(state.selectedSubjectId ? filterCoursesBySubject(state.selectedSubjectId) : state.courses);
      }
    }
  }

  async function loadNextCourses() {
    if (!state.courseNextPage || state.searchQuery) return;
    const button = Array.from(document.querySelectorAll("#wa-ph-course-grid button"))
      .find(function (item) { return item.dataset.waPhLoadMore === "true"; });
    if (button) {
      button.disabled = true;
      button.textContent = "Loading...";
    }
    try {
      const pageResult = await fetchCourses(state.courseNextPage);
      state.courses = mergeUniqueCourses(state.courses, pageResult.records);
      state.courseNextPage = pageResult.nextPage;
      state.courseTotal = pageResult.total;
      state.coursePageCount = pageResult.pageCount;
      renderCourses(filterCoursesBySubject(state.selectedSubjectId));
    } catch (error) {
      console.error("Course pagination error:", error);
      if (button) {
        button.disabled = false;
        button.textContent = "Try Loading More Again";
      }
    }
  }

  function escapeHtml(value) {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
  }

  function openContactModal(course) {
    state.selectedCourse = course || null;
    document.getElementById("wa-ph-course-name").value = course ? (course.name || course.title || "") : "General programme enquiry";
    document.getElementById("wa-ph-form-feedback").textContent = "";
    const modalElement = document.getElementById("wa-ph-contact-modal");
    const modal = bootstrap.Modal.getOrCreateInstance(modalElement);
    modal.show();
  }

  async function submitContactEnquiry(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const feedback = document.getElementById("wa-ph-form-feedback");
    if (!form.checkValidity()) {
      form.classList.add("was-validated");
      feedback.textContent = "Please complete the required fields.";
      feedback.style.color = "#b42318";
      return;
    }

    const payload = Object.fromEntries(new FormData(form).entries());
    payload.courseId = state.selectedCourse ? state.selectedCourse.id : null;

    if (typeof API_CONFIG.enquiryHandler === "function") {
      try {
        await API_CONFIG.enquiryHandler(payload);
        feedback.textContent = "Thank you. Our team will contact you soon.";
        feedback.style.color = "#147a52";
        form.reset();
        document.getElementById("wa-ph-phone").value = "+63 ";
      } catch (error) {
        console.error("Enquiry submission error:", error);
        feedback.textContent = "We could not send your enquiry. Please try again.";
        feedback.style.color = "#b42318";
      }
    } else {
      feedback.textContent = "Your enquiry is ready to submit. Backend integration is not yet configured.";
      feedback.style.color = "#175cd3";
      console.info("Enquiry payload prepared:", payload);
    }
  }

  function handleCourseRegistration(course) {
    const payload = { courseId: course.id, courseName: course.name || course.title, course };
    if (typeof API_CONFIG.registrationHandler === "function") {
      API_CONFIG.registrationHandler(payload);
      return;
    }
    window.alert("Registration for \"" + payload.courseName + "\" is ready for checkout integration.");
  }

  function openCourseDetails(course) {
    document.getElementById("wa-ph-details-title").textContent = course.name || course.title || "Course Details";
    const body = document.getElementById("wa-ph-details-body");
    body.replaceChildren();

    const facts = document.createElement("div");
    facts.className = "wa-ph-detail-grid";
    [
      ["Duration", course.length || course.duration || "Not specified"],
      // ["Qualification", course.accreditation || course.certificate_name || "View available information"],
      // ["Entry requirements", stripHtml(course.Eligibility || course.entry_requirements || course.compatibility) || "Not specified"],
      // ["Course fee", getCoursePrice(course) ? "USD " + getCoursePrice(course) : "Contact us"]
    ].forEach(function (item) {
      const fact = document.createElement("div");
      fact.className = "wa-ph-detail-fact";
      const label = document.createElement("span");
      label.textContent = item[0];
      const value = document.createElement("strong");
      value.textContent = item[1];
      fact.append(label, value);
      facts.appendChild(fact);
    });
    body.appendChild(facts);

    addDetailSection(body, "Course Overview", course.short_description);
    addDetailSection(body, "Course Description", course.description);
    addDetailSection(body, "Course Modules", course.module_description);
    addDetailSection(body, "Competencies", course.Competency || course.competencies || course.course_objective);
    addDetailSection(body, "Exam Guidelines", course.exam_guideline);
    // addDetailSection(body, "Compatibility / Entry Requirements", course.Eligibility || course.entry_requirements || course.compatibility);
    addDetailSection(body, "Important Information", course.course_details || course.Takeaway);

    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById("wa-ph-details-modal"));
    modal.show();
  }

  function addDetailSection(container, heading, content) {
    if (!stripHtml(content)) return;
    const section = document.createElement("section");
    section.className = "wa-ph-detail-section";
    const title = document.createElement("h3");
    title.textContent = heading;
    const copy = document.createElement("div");
    copy.innerHTML = sanitizeRichText(content);
    section.append(title, copy);
    container.appendChild(section);
  }

  document.addEventListener("DOMContentLoaded", initializeLandingPage);
})();
