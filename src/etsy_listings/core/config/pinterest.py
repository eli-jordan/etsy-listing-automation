"""``pinterest.yaml``: the weekly Pinterest pins' schedule, balance, mix, scene budget, agent,
posting and the seller's occasions (technical design, *Configuration: pinterest.yaml*).

Seller-edited YAML beside ``settings.yaml`` (ADR-0078). A missing file reads as these defaults,
the seeded occasions included; the first save writes them out."""

from __future__ import annotations

import calendar
import re
from typing import Annotated, Final, Literal

import yaml
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

Weekday = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
WEEKDAYS: Final[tuple[Weekday, ...]] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
"""In ``date.weekday()`` order."""

Month = Annotated[int, Field(ge=1, le=12)]

_HH_MM = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")
_OCCASION_ID = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)


class FixedRule(_Model):
    """The same date every year, such as February 14."""

    kind: Literal["fixed"] = "fixed"
    month: Month
    day: int = Field(ge=1, le=31)

    @model_validator(mode="after")
    def a_real_date(self) -> FixedRule:
        # February 29 is refused: it has no day in most years.
        if self.day > calendar.monthrange(2027, self.month)[1]:
            raise ValueError(f"{calendar.month_name[self.month]} has no day {self.day}")
        return self


class NthWeekdayRule(_Model):
    """The nth weekday of a month (2nd Sunday in May), or the last one with ``n: -1``."""

    kind: Literal["nth_weekday"] = "nth_weekday"
    month: Month
    weekday: Weekday
    n: Literal[1, 2, 3, 4, 5, -1]
    offset_days: int = Field(0, ge=-7, le=7)
    """Days after that weekday: Black Friday is the day after the 4th Thursday in November
    (the prototype's ``plus``)."""


class EasterRule(_Model):
    """Western Easter Sunday."""

    kind: Literal["easter"] = "easter"


class MonthRule(_Model):
    """A whole month, such as Black History Month: the occasion's day is the month's last."""

    kind: Literal["month"] = "month"
    month: Month


Rule = Annotated[FixedRule | NthWeekdayRule | EasterRule | MonthRule, Field(discriminator="kind")]


class Occasion(_Model):
    """An entry on This Year."""

    id: str
    """Stable across renames: the routes and the YAML's row matching use it."""
    name: str = Field(min_length=1)
    rule: Rule
    lead_days: int = Field(ge=0, le=180)
    """Pinning starts this many days before the occasion's day (or its month's first day)."""
    sections: tuple[str, ...] = ()
    """Shop sections whose listings all match, by name."""
    keywords: tuple[str, ...] = ()
    """Matched as whole words, case-insensitive, against each listing's title and tags."""
    always: tuple[str, ...] = ()
    """Listing names matched by hand."""
    never: tuple[str, ...] = ()
    """Listing names kept out by hand, even when they match otherwise."""

    @field_validator("id")
    @classmethod
    def a_slug(cls, value: str) -> str:
        if not _OCCASION_ID.fullmatch(value):
            raise ValueError("use lower-case letters, digits and hyphens, such as mothers-day")
        return value

    @field_validator("keywords")
    @classmethod
    def no_blank_keywords(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        return tuple(k.strip() for k in value if k.strip())


_SEEDS: Final = """\
- {id: new-years-eve, name: New Year's Eve, rule: {kind: fixed, month: 12, day: 31}, lead_days: 30,
   sections: [New Years Eve], keywords: [new year, nye]}
- {id: new-year-fitness, name: New Year Fitness Goals, rule: {kind: month, month: 2},
   lead_days: 48, keywords: [fitness, gym, workout, yoga, pilates, pickleball, running]}
- {id: engagement-season, name: Engagement Season, rule: {kind: month, month: 2}, lead_days: 92,
   keywords: [engaged, engagement, fiance, fiancee, she said yes, bride to be, future mrs]}
- {id: girls-trip, name: Girls' Trip Season, rule: {kind: month, month: 2}, lead_days: 62,
   keywords: [girls trip, girls weekend, besties]}
- {id: 100th-day-of-school, name: 100th Day of School, rule: {kind: month, month: 2},
   lead_days: 30, keywords: [100 days of school, 100th day]}
- {id: mardi-gras, name: Mardi Gras, rule: {kind: month, month: 2}, lead_days: 30,
   keywords: [mardi gras, fat tuesday, nola]}
- {id: valentines, name: Valentine's Day, rule: {kind: fixed, month: 2, day: 14}, lead_days: 45,
   sections: [Valentine's Day], keywords: [valentine, galentine, love]}
- {id: black-history-month, name: Black History Month, rule: {kind: month, month: 2},
   lead_days: 30, sections: [Black History Month], keywords: [black history, melanin]}
- {id: womens-day, name: International Women's Day, rule: {kind: fixed, month: 3, day: 8},
   lead_days: 30, keywords: [womens day, women's day, feminist, girl power]}
- {id: reading-month, name: Read Across America, rule: {kind: month, month: 3}, lead_days: 30,
   keywords: [read across america, book lover, bookish, reading, librarian]}
- {id: st-patricks, name: St Patrick's Day, rule: {kind: fixed, month: 3, day: 17}, lead_days: 45,
   keywords: [st patrick, shamrock, irish]}
- {id: spring-break, name: Spring Break and Family Vacation, rule: {kind: month, month: 4},
   lead_days: 59, keywords: [spring break, family vacation, family trip]}
- {id: easter, name: Easter, rule: {kind: easter}, lead_days: 30, keywords: [easter, bunny]}
- {id: autism-awareness, name: Autism Awareness Month, rule: {kind: month, month: 4},
   lead_days: 30, keywords: [autism, autistic, neurodiversity, neurodivergent]}
- {id: national-pet-day, name: National Pet Day, rule: {kind: fixed, month: 4, day: 11},
   lead_days: 30,
   keywords: [pet, pets, dog mom, cat mom, dog dad, cat dad, dog lover, cat lover]}
- {id: cinco-de-mayo, name: Cinco de Mayo, rule: {kind: fixed, month: 5, day: 5}, lead_days: 30,
   keywords: [cinco de mayo, fiesta]}
- {id: teacher-appreciation, name: Teacher Appreciation Day,
   rule: {kind: nth_weekday, month: 5, weekday: mon, n: 1, offset_days: 1}, lead_days: 30,
   keywords: [teacher, teaching, educator]}
- {id: nurses-week, name: National Nurses Week, rule: {kind: fixed, month: 5, day: 6},
   lead_days: 30, keywords: [nurse, nursing, rn]}
- {id: mental-health-month, name: Mental Health Awareness Month, rule: {kind: month, month: 5},
   lead_days: 21, keywords: [mental health, self care, anxiety, therapy]}
- {id: mothers-day, name: Mother's Day, rule: {kind: nth_weekday, month: 5, weekday: sun, n: 2},
   lead_days: 45, keywords: [mom, mother, mama]}
- {id: graduation, name: Graduation and Last Day of School, rule: {kind: month, month: 6},
   lead_days: 61, keywords: [graduation, graduate, grad, class of, senior, last day of school]}
- {id: pride, name: Pride, rule: {kind: month, month: 6}, lead_days: 21,
   keywords: [pride, rainbow, lgbtq]}
- {id: fathers-day, name: Father's Day, rule: {kind: nth_weekday, month: 6, weekday: sun, n: 3},
   lead_days: 45, keywords: [dad, father]}
- {id: juneteenth, name: Juneteenth, rule: {kind: fixed, month: 6, day: 19}, lead_days: 30,
   keywords: [juneteenth, freedom day, black history]}
- {id: fourth-of-july, name: Fourth of July, rule: {kind: fixed, month: 7, day: 4},
   lead_days: 45,
   keywords: [4th of july, fourth of july, independence day, patriotic, red white and blue, usa]}
- {id: christmas-in-july, name: Christmas in July, rule: {kind: month, month: 7}, lead_days: 7,
   sections: [Christmas], keywords: [christmas in july]}
- {id: summer-travel, name: Summer Vacation and Cruises, rule: {kind: month, month: 8},
   lead_days: 92, keywords: [cruise, vacation, travel, beach, road trip]}
- {id: camping-season, name: Camping and Hiking Season, rule: {kind: month, month: 8},
   lead_days: 92,
   keywords: [camping, camper, hiking, hiker, outdoors, adventure, national park, mountains]}
- {id: wedding-season, name: Wedding and Bachelorette Season, rule: {kind: month, month: 9},
   lead_days: 180,
   keywords: [wedding, bride, bridal, bridesmaid, bachelorette, groom, mr and mrs, just married]}
- {id: back-to-school, name: Back to School, rule: {kind: month, month: 9}, lead_days: 62,
   keywords: [back to school, first day of school, kindergarten, teacher]}
- {id: oktoberfest, name: Oktoberfest, rule: {kind: fixed, month: 10, day: 3}, lead_days: 45,
   keywords: [oktoberfest, prost, beer, bavarian]}
- {id: sober-october, name: Sober October, rule: {kind: month, month: 10}, lead_days: 21,
   keywords: [sober, sobriety, recovery]}
- {id: women-in-business, name: Women in Business Month, rule: {kind: month, month: 10},
   lead_days: 21, keywords: [small business, boss lady, entrepreneur]}
- {id: infant-loss-awareness, name: Pregnancy and Infant Loss Awareness Month,
   rule: {kind: month, month: 10}, lead_days: 21,
   keywords: [infant loss, pregnancy loss, angel baby, in loving memory, memorial]}
- {id: halloween, name: Halloween, rule: {kind: fixed, month: 10, day: 31}, lead_days: 60,
   keywords: [halloween, spooky, skeleton]}
- {id: adoption-month, name: National Adoption Month, rule: {kind: month, month: 11},
   lead_days: 21, keywords: [adoption, adopted, gotcha day, foster]}
- {id: fall, name: Fall, rule: {kind: month, month: 11}, lead_days: 61,
   keywords: [fall, autumn, pumpkin, harvest, sweater weather]}
- {id: fall-sports, name: Fall Sports Season, rule: {kind: month, month: 11}, lead_days: 61,
   keywords: [football, game day, soccer, volleyball, cheer]}
- {id: thanksgiving, name: Thanksgiving,
   rule: {kind: nth_weekday, month: 11, weekday: thu, n: 4}, lead_days: 30,
   keywords: [thanksgiving, thankful]}
- {id: black-friday, name: Black Friday,
   rule: {kind: nth_weekday, month: 11, weekday: thu, n: 4, offset_days: 1}, lead_days: 14,
   sections: [Artistic, Geek Humor], keywords: [gift]}
- {id: hanukkah, name: Hanukkah, rule: {kind: month, month: 12}, lead_days: 30,
   keywords: [hanukkah, chanukah, menorah, dreidel]}
- {id: grandparent-gifts, name: Grandparent Gifts, rule: {kind: month, month: 12}, lead_days: 30,
   keywords: [grandma, grandpa, nana, grandparent, gigi]}
- {id: christmas, name: Christmas, rule: {kind: fixed, month: 12, day: 25}, lead_days: 60,
   sections: [Christmas], keywords: [christmas, xmas, santa]}
"""
"""The prototype's twelve (feat/pinterest-pin-prototypes-1) plus the dated events and seasons of
the Creative Seller Yearly Niche Calendar; its year-round niches, such as birthdays, have no
date to pin towards. A season spanning months is its last month, with ``lead_days`` reaching
back to the season's start (Wedding and Bachelorette Season: March to September). Hanukkah and
Mardi Gras move each year, so they take the month they usually fall in. Sections and keywords are
suggestions the seller changes on This Year (spec, *This Year*)."""

SEEDED_OCCASIONS: Final[tuple[Occasion, ...]] = tuple(
    Occasion.model_validate(row) for row in yaml.safe_load(_SEEDS)
)


class ScheduleSettings(_Model):
    """Spec, *Pins per week and posting time*."""

    pins_per_week: int = Field(7, ge=1, le=14)
    days: tuple[Weekday, ...] = WEEKDAYS
    """The posting days; above 7 a week, some get a second pin at ``second_pin_at``."""
    post_at: Literal["20:00", "12:00", "09:00"] = "20:00"
    """US Eastern."""
    second_pin_at: str = "12:00"
    """US Eastern, for the pins above one a day."""
    prepare: Literal["sat-09:00", "sun-09:00", "fri-18:00"] = "sat-09:00"
    """When next week's pins are built, in the PC's time zone."""

    @field_validator("days")
    @classmethod
    def some_days_once_each(cls, value: tuple[Weekday, ...]) -> tuple[Weekday, ...]:
        if not value:
            raise ValueError("choose at least one posting day")
        return tuple(day for day in WEEKDAYS if day in value)

    @field_validator("second_pin_at")
    @classmethod
    def twenty_four_hour(cls, value: str, info: ValidationInfo) -> str:
        if not _HH_MM.fullmatch(value):
            raise ValueError("give a 24-hour time such as 12:00")
        # A slot is one posting time (technical design, *Words*): two at once would post two
        # pins together. Keyed on this field so the settings save names it.
        if value == info.data.get("post_at"):
            raise ValueError("the second pin needs its own time, not the posting time")
        return value


class Shares(_Model):
    seasonal: int = Field(60, ge=0, le=100)
    new: int = Field(20, ge=0, le=100)
    best: int = Field(20, ge=0, le=100)

    @model_validator(mode="after")
    def whole(self) -> Shares:
        total = self.seasonal + self.new + self.best
        if total != 100:  # noqa: PLR2004 -- percent
            raise ValueError(f"the shares total {total}%, not 100%")
        return self


class BalanceSettings(_Model):
    """Spec, *Which listings get pinned*: the What to pin split."""

    auto: bool = True
    """Auto-adjust from clicks: each Monday's read-back sets automatic shares (kept in
    ``KV_PINTEREST_AUTO``) and builds use those; until a read-back has, they use ``shares``."""
    shares: Shares = Field(default_factory=Shares)
    """The hand-set split: what builds use while ``auto`` is off, and auto-adjust's starting
    point."""


class MixSettings(_Model):
    """Spec, *What a pin looks like*: at 7 a week, 2 AI scenes and 1 slideshow."""

    auto: bool = True
    """Auto-adjust from clicks: each Monday's read-back sets an automatic mix (kept in
    ``KV_PINTEREST_AUTO``) and builds use it; until a read-back has, they use the hand-set
    counts below."""
    scenes_per_week: int = Field(2, ge=0, le=14)
    """Hand-set: used while ``auto`` is off, and auto-adjust's starting point; the rest of the
    week is app-made."""
    videos_per_week: int = Field(1, ge=0, le=14)
    """Hand-set, as ``scenes_per_week``."""


class ScenesSettings(_Model):
    monthly_budget: int = Field(15, ge=0, le=500)
    """Kittl AI scenes a month; each new or remade scene uses one."""


class AgentSettings(_Model):
    """The pin week's T3 thread. The first save copies ``t3_project``, ``provider``, ``model``
    and ``options`` from ``custom_designs.design_runs``."""

    t3_project: str | None = None
    provider: str | None = None
    model: str | None = None
    options: dict[str, str] = Field(default_factory=dict)
    timeout_minutes: int = Field(60, ge=5, le=600)
    """How long a build turn may run before the week is marked ready as it stands."""


class PostingSettings(_Model):
    pages_repo: str = "eli-jordan/naturallyinkedstudio-pins"
    pages_url: str = "https://eli-jordan.github.io/naturallyinkedstudio-pins/"
    pages_clone: str | None = None
    """The local clone the agent pushes media from. While it is unset, every post turn fails
    and tells the seller to set it here."""
    link_base: str = "https://naturallyinkedstudio.etsy.com/listing/"
    account_time_zone: str = "America/New_York"
    """The zone of the publish dates the agent compares with what Pinterest shows (verify and
    readback). The CSV itself is always in UTC."""


DEFAULT_LOGO: Final = "common-media/pinterest-logo.png"


class PinterestSettings(_Model):
    schedule: ScheduleSettings = Field(default_factory=ScheduleSettings)
    balance: BalanceSettings = Field(default_factory=BalanceSettings)
    mix: MixSettings = Field(default_factory=MixSettings)
    scenes: ScenesSettings = Field(default_factory=ScenesSettings)
    agent: AgentSettings = Field(default_factory=AgentSettings)
    posting: PostingSettings = Field(default_factory=PostingSettings)
    logo: str = DEFAULT_LOGO
    """Workspace-relative."""
    occasions: tuple[Occasion, ...] = SEEDED_OCCASIONS

    @field_validator("schedule", "balance", "mix", "scenes", "agent", "posting", mode="before")
    @classmethod
    def absent_is_empty(cls, value: object) -> object:
        return {} if value is None else value

    @field_validator("occasions", mode="before")
    @classmethod
    def absent_is_none(cls, value: object) -> object:
        # ``occasions:`` written empty means none, not the seeded ones.
        return () if value is None else value

    @field_validator("occasions")
    @classmethod
    def unique_ids(cls, value: tuple[Occasion, ...]) -> tuple[Occasion, ...]:
        ids = [occasion.id for occasion in value]
        if duplicated := sorted({i for i in ids if ids.count(i) > 1}):
            raise ValueError(f"occasion ids must be unique: {', '.join(duplicated)}")
        return value

    def occasion(self, occasion_id: str) -> Occasion | None:
        return next((o for o in self.occasions if o.id == occasion_id), None)
