# SPDX-License-Identifier: Apache-2.0
# Compatibility package for the upstream master luci-app-qos-legacy name.
include $(TOPDIR)/rules.mk
PKG_NAME:=nuci-app-qos-legacy
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
include $(INCLUDE_DIR)/package.mk

define Package/nuci-app-qos-legacy
  SECTION:=nuci
  CATEGORY:=NuCI
  SUBMENU:=Applications
  TITLE:=NuCI QoS legacy compatibility package (qos-scripts)
  DEPENDS:=+nuci-app-qos
  PKGARCH:=all
endef

define Package/nuci-app-qos-legacy/description
  Upstream LuCI master renamed luci-app-qos to luci-app-qos-legacy while
  retaining the same qos-scripts backend. Install NuCI QoS through this
  compatibility package name.
endef

define Build/Compile
endef

define Package/nuci-app-qos-legacy/install
	true
endef

$(eval $(call BuildPackage,nuci-app-qos-legacy))
